-- Fatima's studio rules (December 2026):
--  * memberships Bronze £46 / 4, Silver £80 / 8, Gold £90 / 12, paid by GoCardless Direct Debit
--  * pay as you go £13 a class, paid by card through Stripe
--  * unused credits roll over to the next month only, then expire; the oldest are used first
--  * memberships can be paused; credits can be adjusted by hand
--  * waiting list fills spaces automatically; members without credits are offered the space
--  * holiday closures, several coaches and venues

-- ---------- settings ----------
alter table public.settings drop column credits_roll_over;
alter table public.settings
  add column credit_valid_months    int not null default 2 check (credit_valid_months between 1 and 12),
                                    -- 2 = the month they are given for, plus the month after
  add column payg_price_pence       int not null default 1300 check (payg_price_pence >= 0),
  add column payment_hold_minutes   int not null default 31 check (payment_hold_minutes between 31 and 120),
                                    -- a space is held this long while someone pays (Stripe needs 30+)
  add column waitlist_offer_minutes int not null default 60 check (waitlist_offer_minutes between 5 and 1440),
  add column expiry_warning_days    int not null default 3;

-- card payments are only for pay as you go now; memberships are Direct Debit
alter table public.tiers drop column stripe_price_id;

-- ---------- memberships: pausing and the Direct Debit they belong to ----------
alter table public.profiles drop constraint profiles_membership_status_check;
alter table public.profiles add constraint profiles_membership_status_check
  check (membership_status in ('none','active','past_due','paused','cancelled'));
alter table public.profiles
  add column paused_at                  timestamptz,
  add column gocardless_subscription_id text unique;

-- ---------- credits come in batches that expire ----------
create table public.credit_lots (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.profiles(id) on delete cascade,
  source      text not null check (source in ('membership','payg','adjustment','refund')),
  granted     int  not null check (granted > 0),
  remaining   int  not null check (remaining >= 0),
  granted_at  timestamptz not null default now(),
  expires_at  timestamptz,          -- null while the membership is paused (see paused_left)
  paused_left interval,             -- time that was left when the membership was paused
  warned      boolean not null default false
);
create index credit_lots_member on public.credit_lots (member_id, expires_at) where remaining > 0;

-- which batch paid for which booking, so a refund goes back where it came from
create table public.credit_lot_uses (
  booking_id uuid not null references public.bookings(id) on delete cascade,
  lot_id     uuid not null references public.credit_lots(id) on delete cascade,
  amount     int  not null check (amount > 0),
  primary key (booking_id, lot_id)
);

alter table public.credit_lots enable row level security;
alter table public.credit_lot_uses enable row level security;  -- no policies: server only
create policy credit_lots_read on public.credit_lots for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.credit_lots from authenticated, anon;

-- credits members already had become one batch
insert into public.credit_lots (member_id, source, granted, remaining, expires_at)
select id, 'adjustment', credits, credits, now() + make_interval(months => (select credit_valid_months from settings))
  from public.profiles where credits > 0;

-- usable credits for a class at a given time (a credit can't be used for a class after it expires)
create function public._usable_credits(p_member uuid, p_at timestamptz default now())
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(remaining), 0)::int from credit_lots
   where member_id = p_member and remaining > 0
     and (expires_at is null or expires_at > greatest(p_at, now()))
$$;

-- one place that changes a balance and writes the ledger.
--  negative: takes from the batches that expire first (and must still be valid on the class date)
--  refund:   goes back into the batches the booking used
--  positive: a new batch that lasts credit_valid_months
create or replace function public._change_credits(p_member uuid, p_delta int, p_reason text, p_booking uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_at      timestamptz := now();
  v_need    int;
  v_take    int;
  v_back    int := 0;
  v_balance int;
  v_months  int;
  l         record;
  u         record;
begin
  perform 1 from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;
  select credit_valid_months into v_months from settings;

  if p_delta < 0 then
    if p_booking is not null then
      select greatest(se.starts_at, now()) into v_at
        from bookings b join sessions se on se.id = b.session_id where b.id = p_booking;
      v_at := coalesce(v_at, now());
    end if;
    v_need := -p_delta;
    for l in select * from credit_lots
              where member_id = p_member and remaining > 0 and (expires_at is null or expires_at > v_at)
              order by expires_at nulls last, granted_at, id
              for update loop
      v_take := least(l.remaining, v_need);
      update credit_lots set remaining = remaining - v_take where id = l.id;
      if p_booking is not null then
        insert into credit_lot_uses (booking_id, lot_id, amount) values (p_booking, l.id, v_take)
        on conflict (booking_id, lot_id) do update set amount = credit_lot_uses.amount + excluded.amount;
      end if;
      v_need := v_need - v_take;
      exit when v_need = 0;
    end loop;
    if v_need > 0 then
      if p_booking is not null and _usable_credits(p_member) >= -p_delta then
        raise exception 'credits_expire_before_class';
      end if;
      raise exception 'not_enough_credits';
    end if;

  elsif p_delta > 0 then
    if p_reason = 'refund' and p_booking is not null then
      -- back into the batches it came from, if they're still valid
      for u in select cu.*, cl.expires_at from credit_lot_uses cu join credit_lots cl on cl.id = cu.lot_id
                where cu.booking_id = p_booking for update of cu loop
        exit when v_back >= p_delta;
        if u.expires_at is null or u.expires_at > now() then
          update credit_lots set remaining = remaining + least(u.amount, p_delta - v_back) where id = u.lot_id;
          v_back := v_back + least(u.amount, p_delta - v_back);
        end if;
      end loop;
      delete from credit_lot_uses where booking_id = p_booking;
    end if;
    if p_delta > v_back then
      insert into credit_lots (member_id, source, granted, remaining, expires_at)
      values (p_member,
              case when p_reason = 'monthly_allocation' then 'membership'
                   when p_reason = 'payg' then 'payg'
                   when p_reason = 'refund' then 'refund'
                   else 'adjustment' end,
              p_delta - v_back, p_delta - v_back,
              case when (select membership_status from profiles where id = p_member) = 'paused' then null
                   else now() + make_interval(months => v_months) end);
    end if;
  end if;

  v_balance := _usable_credits(p_member);
  update profiles set credits = v_balance where id = p_member;
  if p_delta <> 0 then
    insert into credit_ledger (member_id, delta, balance, reason, booking_id)
    values (p_member, p_delta, v_balance, p_reason, p_booking);
  end if;
  return v_balance;
end $$;

-- scheduled: expire old credits, and warn members a few days before
create function public.expire_credits() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_bal int; n int := 0; v_days int;
begin
  select expiry_warning_days into v_days from settings;

  for r in select member_id, sum(remaining)::int as amount, min(expires_at) as at from credit_lots
            where remaining > 0 and not warned and expires_at > now()
              and expires_at <= now() + make_interval(days => v_days)
            group by member_id loop
    update credit_lots set warned = true
     where member_id = r.member_id and remaining > 0 and not warned
       and expires_at <= now() + make_interval(days => v_days);
    insert into notifications (member_id, kind, title, body)
    values (r.member_id, 'credits', 'Credits expiring soon',
      r.amount || ' credit' || case when r.amount = 1 then '' else 's' end || ' expire on ' ||
      to_char(r.at at time zone 'Europe/London', 'Dy DD Mon') || '. Book a class to use ' ||
      case when r.amount = 1 then 'it' else 'them' end || '.');
  end loop;

  for r in select member_id, sum(remaining)::int as amount from credit_lots
            where remaining > 0 and expires_at <= now() group by member_id loop
    perform 1 from profiles where id = r.member_id for update;
    update credit_lots set remaining = 0 where member_id = r.member_id and remaining > 0 and expires_at <= now();
    v_bal := _usable_credits(r.member_id);
    update profiles set credits = v_bal where id = r.member_id;
    insert into credit_ledger (member_id, delta, balance, reason) values (r.member_id, -r.amount, v_bal, 'expired');
    n := n + 1;
  end loop;
  return n;
end $$;

-- new billing period: credits are added to what's left (old batches expire on their own),
-- minus any no-show penalties
create or replace function public.grant_period_credits(p_member uuid, p_tier uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_amount int; v_pen int; v_bal int;
begin
  select monthly_credits into v_amount from tiers where id = p_tier;
  if v_amount is null then raise exception 'tier_not_found'; end if;
  select pending_penalty into v_pen from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;
  if (select membership_status from profiles where id = p_member) = 'paused' then
    perform _set_paused(p_member, false);
  end if;

  update profiles set tier_id = p_tier, membership_status = 'active', pending_penalty = 0 where id = p_member;
  v_bal := _change_credits(p_member, v_amount, 'monthly_allocation');
  if v_pen > 0 and v_bal > 0 then
    v_bal := _change_credits(p_member, -least(v_pen, v_bal), 'no_show_penalty');
  end if;
  return v_bal;
end $$;

-- pause: credits stop counting down until the membership is resumed
create function public._set_paused(p_member uuid, p_paused boolean)
returns void language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  select * into p from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;
  if p_paused and p.membership_status <> 'paused' then
    update credit_lots set paused_left = expires_at - now(), expires_at = null
     where member_id = p_member and remaining > 0 and expires_at > now();
    update profiles set membership_status = 'paused', paused_at = now() where id = p_member;
    perform _notify(p_member, 'Membership paused',
      'Your membership is paused. No payments are taken and your credits won''t expire until it restarts.');
  elsif not p_paused and p.membership_status = 'paused' then
    update credit_lots set expires_at = now() + paused_left, paused_left = null, warned = false
     where member_id = p_member and expires_at is null and paused_left is not null;
    update profiles set membership_status = 'active', paused_at = null where id = p_member;
    perform _notify(p_member, 'Membership restarted', 'Welcome back! Your membership is active again.');
  end if;
end $$;

-- the status buttons in the dashboard can't pause: that goes through Pause (which also pauses the Direct Debit)
create or replace function public.admin_update_member(p_member uuid, p_role text, p_tier uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old text;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if p_member = auth.uid() and p_role <> 'admin' then raise exception 'cannot_remove_own_admin'; end if;
  select membership_status into v_old from profiles where id = p_member;
  if (p_status = 'paused') <> (v_old = 'paused') then raise exception 'use_pause_button'; end if;
  update profiles set role = p_role, tier_id = p_tier, membership_status = p_status where id = p_member;
end $$;

-- ---------- spaces held while someone pays, or offered from the waiting list ----------
create table public.seat_holds (
  session_id uuid not null references public.sessions(id) on delete cascade,
  member_id  uuid not null references public.profiles(id) on delete cascade,
  reason     text not null check (reason in ('payment','waitlist')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (session_id, member_id)
);
alter table public.seat_holds enable row level security;  -- read through list_classes
revoke all on public.seat_holds from authenticated, anon;

drop function public._seats_taken(uuid);
create function public._seats_taken(p_session uuid, p_except uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select (select count(*) from bookings where session_id = p_session and status in ('booked','attended'))::int
       + (select count(*) from seat_holds where session_id = p_session and expires_at > now()
             and member_id is distinct from p_except)::int
$$;

-- book (or join the waiting list) for a member; used by the app and by card payments
create function public._book(p_member uuid, p_session uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare s record; b bookings;
begin
  select se.*, ct.credits_cost into s
    from sessions se join class_types ct on ct.id = se.class_type_id
   where se.id = p_session
     for update of se;
  if not found then raise exception 'class_not_found'; end if;
  if s.cancelled then raise exception 'class_cancelled'; end if;
  if s.starts_at <= now() then raise exception 'class_started'; end if;
  if exists (select 1 from bookings where session_id = p_session and member_id = p_member
             and status in ('booked','waitlist')) then
    raise exception 'already_booked';
  end if;
  perform 1 from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;

  if _seats_taken(p_session, p_member) < s.capacity then
    if _usable_credits(p_member, s.starts_at) < s.credits_cost then
      if _usable_credits(p_member) >= s.credits_cost then raise exception 'credits_expire_before_class'; end if;
      raise exception 'not_enough_credits';
    end if;
    insert into bookings (session_id, member_id, status, credits_spent)
    values (p_session, p_member, 'booked', s.credits_cost)
    returning * into b;
    perform _change_credits(p_member, -s.credits_cost, 'booking', b.id);
    delete from seat_holds where session_id = p_session and member_id = p_member;
  else
    -- full: anyone can queue; no credit is taken until a space is given
    insert into bookings (session_id, member_id, status)
    values (p_session, p_member, 'waitlist')
    returning * into b;
  end if;
  return b;
end $$;

create or replace function public.book_class(p_session uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return _book(auth.uid(), p_session);
end $$;

-- fill free spaces from the waiting list, earliest first. Someone with credits is booked in;
-- someone without is offered the space for a while to pay for it, then it moves on.
create or replace function public._promote_waitlist(p_session uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  s        record;
  w        record;
  v_until  timestamptz;
  v_offer  int;
  v_price  int;
  promoted int := 0;
begin
  select se.*, ct.credits_cost, ct.name as class_name
    into s from sessions se join class_types ct on ct.id = se.class_type_id where se.id = p_session;
  if not found or s.cancelled or s.starts_at <= now() then return 0; end if;
  select waitlist_offer_minutes, payg_price_pence into v_offer, v_price from settings;

  while _seats_taken(p_session) < s.capacity loop
    select b.* into w from bookings b
     where b.session_id = p_session and b.status = 'waitlist'
     order by b.created_at limit 1
     for update of b;
    exit when not found;

    if _usable_credits(w.member_id, s.starts_at) >= s.credits_cost then
      update bookings set status = 'booked', credits_spent = s.credits_cost, updated_at = now() where id = w.id;
      perform _change_credits(w.member_id, -s.credits_cost, 'booking', w.id);
      insert into notifications (member_id, session_id, kind, title, body)
      values (w.member_id, p_session, 'waitlist', 'You''re in!',
        'A space opened in ' || s.class_name || ' on ' ||
        to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') || '. You''re booked in.');
      promoted := promoted + 1;
    else
      v_until := least(now() + make_interval(mins => v_offer), s.starts_at);
      update bookings set status = 'cancelled', updated_at = now() where id = w.id;
      insert into seat_holds (session_id, member_id, reason, expires_at)
      values (p_session, w.member_id, 'waitlist', v_until)
      on conflict (session_id, member_id) do update set reason = 'waitlist', expires_at = excluded.expires_at;
      insert into notifications (member_id, session_id, kind, title, body)
      values (w.member_id, p_session, 'waitlist', 'A space is yours if you want it',
        'A space opened in ' || s.class_name || ' on ' ||
        to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') ||
        '. We''re holding it for you until ' || to_char(v_until at time zone 'Europe/London', 'HH24:MI') ||
        '. Open the app to pay £' || to_char(v_price / 100.0, 'FM990.00') || ' and book.');
    end if;
  end loop;
  return promoted;
end $$;

-- a member turns down a space held for her
create function public.release_my_hold(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from seat_holds where session_id = p_session and member_id = auth.uid();
  if found then perform _promote_waitlist(p_session); end if;
end $$;

-- scheduled: holds that ran out free their space for the next person
create function public.release_expired_holds() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in delete from seat_holds where expires_at <= now() returning session_id loop
    n := n + 1;
  end loop;
  for r in select distinct se.id from sessions se
            where se.starts_at > now() and not se.cancelled
              and exists (select 1 from bookings b where b.session_id = se.id and b.status = 'waitlist') loop
    perform _promote_waitlist(r.id);
  end loop;
  return n;
end $$;

-- ---------- pay as you go ----------

-- a member is about to pay by card: check the class and hold a space while she pays
create function public.start_payg_hold(p_member uuid, p_session uuid)
returns table (price_pence int, class_name text, starts_at timestamptz, hold_until timestamptz)
language plpgsql security definer set search_path = public as $$
declare s record; v_until timestamptz;
begin
  select se.*, ct.name as cname into s
    from sessions se join class_types ct on ct.id = se.class_type_id where se.id = p_session for update of se;
  if not found then raise exception 'class_not_found'; end if;
  if s.cancelled then raise exception 'class_cancelled'; end if;
  if s.starts_at <= now() then raise exception 'class_started'; end if;
  if exists (select 1 from bookings b where b.session_id = p_session and b.member_id = p_member
             and b.status = 'booked') then
    raise exception 'already_booked';
  end if;
  if _seats_taken(p_session, p_member) >= s.capacity then raise exception 'class_full'; end if;

  v_until := now() + make_interval(mins => (select payment_hold_minutes from settings));
  insert into seat_holds (session_id, member_id, reason, expires_at)
  values (p_session, p_member, 'payment', v_until)
  on conflict (session_id, member_id) do update
    set reason = 'payment', expires_at = greatest(seat_holds.expires_at, excluded.expires_at)
  returning seat_holds.expires_at into v_until;
  return query select (select payg_price_pence from settings), s.cname, s.starts_at, v_until;
end $$;

-- the card payment went through: a credit is added and used for the class.
-- If the class filled up or was cancelled meanwhile, she keeps the credit for another class.
create function public.record_payg_payment(p_event text, p_member uuid, p_session uuid, p_ref text, p_amount int)
returns text language plpgsql security definer set search_path = public as $$
declare s record; b bookings;
begin
  insert into processed_events (id) values (p_event) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  select se.*, ct.name as cname, ct.credits_cost into s
    from sessions se join class_types ct on ct.id = se.class_type_id where se.id = p_session;
  insert into payments (member_id, provider, provider_ref, amount_pence, description)
  values (p_member, 'stripe', p_ref, p_amount,
          'Pay as you go: ' || coalesce(s.cname, 'class') ||
          coalesce(' ' || to_char(s.starts_at at time zone 'Europe/London', 'DD Mon HH24:MI'), ''))
  on conflict (provider_ref) do nothing;
  if not found then return 'duplicate'; end if;

  perform _change_credits(p_member, greatest(coalesce(s.credits_cost, 1), 1), 'payg');
  begin
    b := _book(p_member, p_session);
    if b.status = 'booked' then return 'booked'; end if;
    -- full: she's queued now; she keeps the credit and will be booked in if a space opens
    delete from seat_holds where session_id = p_session and member_id = p_member;
    perform _notify(p_member, 'Payment received',
      'Thanks! ' || s.cname || ' filled up while you were paying, so you''re first in line on the waiting list. ' ||
      'Your credit is safe: if no space opens, use it for another class.');
    return 'waitlist';
  exception when others then
    delete from seat_holds where session_id = p_session and member_id = p_member;
    perform _notify(p_member, 'Payment received',
      'Thanks! We couldn''t book ' || coalesce(s.cname, 'the class') ||
      ' (it may have been cancelled or already started), so you have a credit to use on another class.');
    return 'credit';
  end;
end $$;

-- the payment page was closed or ran out: free the space
create function public.release_payment_hold(p_member uuid, p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from seat_holds where session_id = p_session and member_id = p_member and reason = 'payment';
  if found then perform _promote_waitlist(p_session); end if;
end $$;

-- ---------- holiday closures ----------
create table public.closures (
  id         uuid primary key default gen_random_uuid(),
  starts_on  date not null,
  ends_on    date not null,
  reason     text not null default '',
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
alter table public.closures enable row level security;
create policy closures_read on public.closures for select to authenticated using (true);
revoke insert, update, delete on public.closures from authenticated, anon;
alter table public.sessions add column closure_id uuid references public.closures(id) on delete set null;

-- block out dates: classes in the range are cancelled (credits back, members told)
-- and the weekly timetable skips those days
create function public.admin_add_closure(p_from date, p_to date, p_reason text default '')
returns int language plpgsql security definer set search_path = public as $$
declare c closures; r record; n int := 0;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if p_to < p_from then raise exception 'bad_dates'; end if;
  insert into closures (starts_on, ends_on, reason) values (p_from, p_to, p_reason) returning * into c;
  for r in select id from sessions
            where not cancelled and starts_at > now()
              and (starts_at at time zone 'Europe/London')::date between p_from and p_to loop
    perform admin_cancel_class(r.id, case when p_reason <> '' then 'The studio is closed: ' || p_reason || '.'
                                          else 'The studio is closed that day.' end);
    update sessions set closure_id = c.id where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- remove a closure: its classes come back (members need to book again)
create function public.admin_remove_closure(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  update sessions set cancelled = false, closure_id = null
   where closure_id = p_id and starts_at > now();
  get diagnostics n = row_count;
  delete from closures where id = p_id;
  perform generate_sessions(4);
  return n;
end $$;

create or replace function public.generate_sessions(p_weeks int default 4)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is not null and not is_admin() then raise exception 'not_allowed'; end if;
  with days as (
    select (now() at time zone 'Europe/London')::date + i as d
      from generate_series(0, p_weeks * 7 - 1) i
  ), ins as (
    insert into sessions (class_type_id, trainer_id, starts_at, capacity, location, slot_id)
    select ts.class_type_id, ts.trainer_id,
           (days.d + ts.start_time) at time zone 'Europe/London',
           ts.capacity, ts.location, ts.id
      from timetable_slots ts
      join days on extract(dow from days.d) = ts.weekday
     where ts.active
       and (days.d + ts.start_time) at time zone 'Europe/London' > now()
       and not exists (select 1 from closures c where days.d between c.starts_on and c.ends_on)
    on conflict (slot_id, starts_at) where slot_id is not null do nothing
    returning 1)
  select count(*)::int into n from ins;
  return n;
end $$;

-- ---------- venues ----------
create table public.venues (
  id      uuid primary key default gen_random_uuid(),
  name    text not null unique,     -- what classes show as their location
  address text not null default '',
  active  boolean not null default true
);
alter table public.venues enable row level security;
create policy venues_read on public.venues for select to authenticated using (true);
create policy venues_admin on public.venues for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.venues from anon;
insert into public.venues (name, address) values ('Woodford studio', 'Private Studio Gym, Woodford IG8 0AX');

-- ---------- the timetable the app reads ----------
drop function public.list_classes(timestamptz, timestamptz);
create function public.list_classes(p_from timestamptz, p_to timestamptz)
returns table (
  session_id uuid, starts_at timestamptz, capacity int, location text, venue_address text, cancelled boolean,
  class_type_id uuid, class_name text, description text, colour text, duration_min int, credits_cost int,
  trainer_name text, seats_taken int, waitlist_count int,
  my_booking_id uuid, my_status text, my_waitlist_position int, my_checked_in boolean,
  my_hold_until timestamptz, my_usable_credits int
)
language sql stable security definer set search_path = public as $$
  select se.id, se.starts_at, se.capacity, se.location, v.address, se.cancelled,
         ct.id, ct.name, ct.description, ct.colour, ct.duration_min, ct.credits_cost,
         t.name,
         _seats_taken(se.id),
         (select count(*)::int from bookings x where x.session_id = se.id and x.status = 'waitlist'),
         mb.id, mb.status,
         case when mb.status = 'waitlist' then
           (select count(*)::int from bookings x where x.session_id = se.id and x.status = 'waitlist'
              and x.created_at <= mb.created_at)
         end,
         mb.checked_in_at is not null,
         (select h.expires_at from seat_holds h where h.session_id = se.id and h.member_id = auth.uid()
             and h.expires_at > now()),
         _usable_credits(auth.uid(), se.starts_at)
    from sessions se
    join class_types ct on ct.id = se.class_type_id
    left join trainers t on t.id = se.trainer_id
    left join venues v on v.name = se.location
    left join lateral (
      select b.id, b.status, b.created_at, b.checked_in_at from bookings b
       where b.session_id = se.id and b.member_id = auth.uid()
       order by (b.status in ('booked','waitlist','attended','no_show')) desc, b.created_at desc
       limit 1
    ) mb on true
   where se.starts_at >= p_from and se.starts_at < p_to
     and auth.uid() is not null
   order by se.starts_at
$$;

-- ---------- scheduled jobs ----------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('expire-credits', '7 * * * *', 'select public.expire_credits()');
    perform cron.schedule('release-holds', '*/2 * * * *', 'select public.release_expired_holds()');
  end if;
end $$;

-- ---------- who can call what ----------
-- internal helpers (names starting with _) are never callable from the app
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like '\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
-- used by server functions (webhooks, payments, schedules) only
revoke execute on function public.expire_credits(), public.release_expired_holds(),
  public.start_payg_hold(uuid,uuid), public.record_payg_payment(text,uuid,uuid,text,int),
  public.release_payment_hold(uuid,uuid), public.grant_period_credits(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public._set_paused(uuid,boolean), public.start_payg_hold(uuid,uuid),
  public.record_payg_payment(text,uuid,uuid,text,int), public.release_payment_hold(uuid,uuid)
  to service_role;
-- the app
revoke execute on function public.release_my_hold(uuid), public.admin_add_closure(date,date,text),
  public.admin_remove_closure(uuid), public.list_classes(timestamptz,timestamptz) from public, anon;
grant execute on function public.release_my_hold(uuid), public.admin_add_closure(date,date,text),
  public.admin_remove_closure(uuid), public.list_classes(timestamptz,timestamptz) to authenticated;
