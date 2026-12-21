-- Fatima's December 2026 requests: a gentler late-cancellation rule, more reminders,
-- milestones, and tools to spot members who haven't been in for a while.

-- ---------------------------------------------------------------------------------------------
-- 1. Late cancellations (less than 24 hours' notice)
--    First each calendar month: a strike, and the credit is given back.
--    Any more that month: the booked class credit is lost. Nothing extra is taken.
-- ---------------------------------------------------------------------------------------------
alter table public.strikes add column credit_returned boolean not null default false;
update public.settings set late_cancel_credit_penalty = 0;

create or replace function public._add_late_cancel(p_member uuid, p_booking uuid, p_class text, p_at timestamptz) returns public.strikes
language plpgsql security definer set search_path = public as $$
declare v_before int; v_free int; v_pen int; st strikes; v_when text; v_first boolean; b bookings;
begin
  select count(*) into v_before from strikes
   where member_id = p_member and kind = 'late_cancel' and removed_at is null
     and date_trunc('month', created_at at time zone 'Europe/London') = date_trunc('month', now() at time zone 'Europe/London');
  select late_cancel_free_per_month, late_cancel_credit_penalty into v_free, v_pen from settings;
  v_first := v_before < v_free;
  if v_first then v_pen := 0; end if;
  insert into strikes (member_id, booking_id, class_name, class_at, penalty, kind, credit_returned)
  values (p_member, p_booking, p_class, p_at, v_pen, 'late_cancel', v_first) returning * into st;

  if v_first then
    -- her strike for the month: the class credit goes back
    select * into b from bookings where id = p_booking for update;
    if found and not b.credit_refunded and b.credits_spent > 0 then
      update bookings set credit_refunded = true, updated_at = now() where id = b.id;
      perform _change_credits(p_member, b.credits_spent, 'refund', b.id);
    end if;
  elsif v_pen > 0 then
    update profiles set pending_penalty = pending_penalty + v_pen where id = p_member;
  end if;

  v_when := to_char(p_at at time zone 'Europe/London', 'Dy DD Mon');
  perform _notify(p_member, 'Late cancellation',
    'You cancelled ' || p_class || ' on ' || v_when || ' less than 24 hours before it started. ' ||
    case when v_first
      then 'This is your strike for this month, so your credit has been returned. Any further late cancellations this month will lose the class credit.'
      else 'As it''s not your first late cancellation this month, the credit for that class has been used' ||
           case when v_pen > 0 then ', and ' || v_pen || case when v_pen = 1 then ' credit' else ' credits' end || ' will come off next month.'
                else '. Strikes reset at the start of each month.' end
    end);
  return st;
end $$;

-- Excusing a late cancellation (coach's discretion) gives the class credit back too.
create or replace function public.admin_remove_strike(p_strike uuid) returns void
language plpgsql security definer set search_path = public as $$
declare st strikes; b bookings; v_back boolean := false;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into st from strikes where id = p_strike for update;
  if not found then raise exception 'strike_not_found'; end if;
  if st.removed_at is not null then return; end if;
  perform _undo_strike_penalty(p_strike);
  update strikes set removed_at = now() where id = p_strike;
  if st.kind = 'late_cancel' then
    select * into b from bookings where id = st.booking_id for update;
    if found and b.status = 'cancelled' and not b.credit_refunded and b.credits_spent > 0 then
      update bookings set credit_refunded = true, updated_at = now() where id = b.id;
      perform _change_credits(st.member_id, b.credits_spent, 'refund', b.id);
      v_back := true;
    end if;
    perform _notify(st.member_id, 'Late cancellation excused',
      'Your late cancellation of ' || st.class_name || ' on ' ||
      to_char(st.class_at at time zone 'Europe/London', 'Dy DD Mon') || ' has been excused' ||
      case when v_back then ' and your credit has been returned'
           when st.penalty > 0 and not st.waived then ', and the extra credit won''t be taken' else '' end || '.');
  else
    perform _notify(st.member_id, 'Missed class removed',
      'Missing ' || st.class_name || ' on ' ||
      to_char(st.class_at at time zone 'Europe/London', 'Dy DD Mon') || ' has been taken off your record' ||
      case when st.penalty > 0 and not st.waived then ', and the extra credit won''t be taken' else '' end || '.');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Reminders and messages
-- ---------------------------------------------------------------------------------------------
-- 48 hours before class: "Upcoming class" (only for bookings made before then), as well as
-- the reminder shortly before class.
create unique index notifications_one_upcoming on public.notifications (member_id, session_id) where kind = 'upcoming';

create or replace function public.queue_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare n int := 0; m int;
begin
  insert into notifications (member_id, session_id, kind, title, body)
  select b.member_id, se.id, 'upcoming', 'Upcoming class',
         ct.name || ' is on ' || to_char(se.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') ||
         ' at ' || se.location || '. Can''t make it? Cancel at least 24 hours before to get your credit back.'
    from bookings b
    join sessions se on se.id = b.session_id
    join class_types ct on ct.id = se.class_type_id
   where b.status = 'booked' and not se.cancelled
     and se.starts_at > now() + interval '24 hours'
     and se.starts_at <= now() + interval '48 hours'
     and b.created_at <= se.starts_at - interval '48 hours'
  on conflict (member_id, session_id) where kind = 'upcoming' do nothing;
  get diagnostics m = row_count; n := n + m;

  insert into notifications (member_id, session_id, kind, title, body)
  select b.member_id, se.id, 'reminder', 'Get ready to feel empowered',
         ct.name || ' starts at ' || to_char(se.starts_at at time zone 'Europe/London', 'HH24:MI') ||
         ' at ' || se.location || '. Check in from the app when you arrive.'
    from bookings b
    join sessions se on se.id = b.session_id
    join class_types ct on ct.id = se.class_type_id
   where b.status = 'booked' and not se.cancelled
     and se.starts_at > now()
     and se.starts_at <= now() + make_interval(mins => (select reminder_minutes from settings))
  on conflict (member_id, session_id) where kind = 'reminder' do nothing;
  get diagnostics m = row_count; n := n + m;
  return n;
end $$;

-- Seven days before credits expire: "You have unused credits"
update public.settings set expiry_warning_days = 7;
create or replace function public.expire_credits() returns integer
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
    values (r.member_id, 'credits', 'You have unused credits',
      r.amount || ' credit' || case when r.amount = 1 then '' else 's' end || ' expire on ' ||
      to_char(r.at at time zone 'Europe/London', 'Dy DD Mon') || '. Book a class to use ' ||
      case when r.amount = 1 then 'it' else 'them' end || ' before then.');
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

-- ---------------------------------------------------------------------------------------------
-- 3. Members who haven't been in for a while
-- ---------------------------------------------------------------------------------------------
alter table public.profiles add column last_nudged_at timestamptz;

-- when she last came to (or was booked into) a class that has happened; her join date if never
create function public._last_seen(p_member uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select max(se.starts_at) from bookings b join sessions se on se.id = b.session_id
      where b.member_id = p_member and b.status in ('attended', 'booked') and se.starts_at < now()),
    (select created_at from profiles where id = p_member));
$$;
revoke all on function public._last_seen(uuid) from public, anon, authenticated;

-- members who could book (active plan, or credits left), aren't paused, have nothing booked
-- coming up, and haven't been to a class for p_days
create function public._inactive_members(p_days int)
returns table (id uuid, full_name text, email text, phone text, last_seen timestamptz, tier text, membership_status text, credits int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.email, p.phone, _last_seen(p.id), t.name, p.membership_status, p.credits
    from profiles p left join tiers t on t.id = p.tier_id
   where p.role = 'member'
     and p.membership_status <> 'paused'
     and (p.membership_status in ('active', 'past_due') or p.credits > 0)
     and _last_seen(p.id) < now() - make_interval(days => p_days)
     and not exists (select 1 from bookings b join sessions se on se.id = b.session_id
                      where b.member_id = p.id and b.status in ('booked', 'waitlist') and se.starts_at > now() and not se.cancelled)
   order by _last_seen(p.id);
$$;
revoke all on function public._inactive_members(int) from public, anon, authenticated;

-- for Fatima: who to check in with personally
create function public.admin_inactive_members(p_days int default 14)
returns table (id uuid, full_name text, email text, phone text, last_seen timestamptz, tier text, membership_status text, credits int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  return query select * from _inactive_members(p_days);
end $$;
revoke all on function public.admin_inactive_members(int) from public, anon;
grant execute on function public.admin_inactive_members(int) to authenticated;

-- 14 days without a class: "We haven't seen you in a while!" (once per absence)
create function public.nudge_inactive() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with due as (
    select i.id from _inactive_members(14) i join profiles p on p.id = i.id
     where p.last_nudged_at is null or p.last_nudged_at < i.last_seen
  ), sent as (
    insert into notifications (member_id, kind, title, body)
    select id, 'nudge', 'We haven''t seen you in a while!',
           'It''s been a couple of weeks since your last class and we''d love to see you back. Book your next class in the app.'
      from due returning member_id
  )
  update profiles set last_nudged_at = now() where id in (select member_id from sent);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.nudge_inactive() from public, anon, authenticated;
select cron.schedule('nudge-inactive', '0 10 * * *', 'select public.nudge_inactive()');

-- ---------------------------------------------------------------------------------------------
-- 4. Milestones: 25, 50, 100 and 200 classes
-- ---------------------------------------------------------------------------------------------
create table public.member_milestones (
  member_id  uuid not null references public.profiles(id) on delete cascade,
  classes    int  not null,
  reached_at timestamptz not null default now(),
  primary key (member_id, classes)
);
alter table public.member_milestones enable row level security;
create policy member_milestones_own on public.member_milestones for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke all on public.member_milestones from anon;

create function public._check_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if new.status = 'attended' and old.status is distinct from 'attended' then
    select count(*) into v_n from bookings where member_id = new.member_id and status = 'attended';
    if v_n in (25, 50, 100, 200) then
      insert into member_milestones (member_id, classes) values (new.member_id, v_n) on conflict do nothing;
      if found then
        perform _notify(new.member_id, v_n || ' classes!',
          'You''ve completed ' || v_n || ' classes with Empower Her. That''s something to be proud of. Keep going!');
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger bookings_milestone after update of status on public.bookings
  for each row execute function public._check_milestone();

-- ---------------------------------------------------------------------------------------------
-- 5. Class occupancy for the report: every regular class (type, day, time), how full it is
-- ---------------------------------------------------------------------------------------------
create function public.admin_class_occupancy(p_from timestamptz, p_to timestamptz)
returns table (class_name text, day text, at text, classes int, avg_booked numeric, avg_capacity numeric, fill_pct numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  return query
  select ct.name, to_char(s.starts_at at time zone 'Europe/London', 'Dy'), to_char(s.starts_at at time zone 'Europe/London', 'HH24:MI'),
         count(*)::int, round(avg(c.cnt), 1), round(avg(s.capacity), 1),
         round(100.0 * sum(c.cnt) / nullif(sum(s.capacity), 0), 0)
    from sessions s
    join class_types ct on ct.id = s.class_type_id
    cross join lateral (select count(*) cnt from bookings b where b.session_id = s.id and b.status in ('booked','attended','no_show')) c
   where s.starts_at between p_from and p_to and not s.cancelled
   group by ct.name, to_char(s.starts_at at time zone 'Europe/London', 'Dy'), to_char(s.starts_at at time zone 'Europe/London', 'HH24:MI'),
            extract(isodow from s.starts_at at time zone 'Europe/London')
   order by 7 desc nulls last, 5 desc;
end $$;
revoke all on function public.admin_class_occupancy(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_class_occupancy(timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. Small updates to existing functions
-- ---------------------------------------------------------------------------------------------
-- cancel_booking: returns the booking as it ends up (credit given back on a first late cancellation)
CREATE OR REPLACE FUNCTION public.cancel_booking(p_booking uuid)
 RETURNS bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid    uuid := auth.uid();
  b        bookings;
  s        sessions;
  v_window int;
  v_name   text;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;

  select * into b from bookings where id = p_booking;
  if not found then raise exception 'booking_not_found'; end if;
  if b.member_id <> v_uid and not is_admin() then raise exception 'not_allowed'; end if;

  select * into s from sessions where id = b.session_id for update;
  select * into b from bookings where id = p_booking for update;   -- re-read under the class lock

  if b.status = 'waitlist' then
    update bookings set status = 'cancelled', updated_at = now() where id = b.id returning * into b;
    return b;
  end if;
  if b.status <> 'booked' then raise exception 'not_cancellable'; end if;
  if s.starts_at <= now() then raise exception 'class_started'; end if;

  select cancel_window_hours into v_window from settings;
  update bookings set status = 'cancelled', updated_at = now(),
         credit_refunded = (now() <= s.starts_at - make_interval(hours => v_window))
   where id = b.id returning * into b;

  if b.credit_refunded and b.credits_spent > 0 then
    perform _change_credits(b.member_id, b.credits_spent, 'refund', b.id);
  elsif not b.credit_refunded and b.member_id = v_uid
        and not exists (select 1 from strikes where booking_id = b.id) then
    select name into v_name from class_types where id = s.class_type_id;
    perform _add_late_cancel(b.member_id, b.id, coalesce(v_name, 'your class'), s.starts_at);
  end if;

  perform _promote_waitlist(s.id);
  select * into b from bookings where id = b.id;  -- a first late cancellation may have given the credit back
  return b;
end $function$;

-- admin_mark_informed: the same
CREATE OR REPLACE FUNCTION public.admin_mark_informed(p_booking uuid, p_in_time boolean)
 RETURNS bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b bookings; s record; v_strike uuid;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into b from bookings where id = p_booking;
  if not found then raise exception 'booking_not_found'; end if;
  perform 1 from sessions where id = b.session_id for update;
  select * into b from bookings where id = p_booking for update;   -- re-read under the class lock
  if b.status not in ('booked', 'attended', 'no_show') then raise exception 'not_booked'; end if;
  select se.starts_at, ct.name into s from sessions se join class_types ct on ct.id = se.class_type_id
   where se.id = b.session_id;

  -- marked as a no-show (or a late cancellation) before: that record and any extra credit go
  select id into v_strike from strikes where booking_id = b.id;
  if v_strike is not null then
    perform _undo_strike_penalty(v_strike);
    delete from strikes where id = v_strike;
  end if;

  update bookings set status = 'cancelled', informed = true, credit_refunded = p_in_time,
         checked_in_at = null, updated_at = now()
   where id = b.id returning * into b;

  if p_in_time then
    if b.credits_spent > 0 then
      perform _change_credits(b.member_id, b.credits_spent, 'refund', b.id);
    end if;
    perform _notify(b.member_id, 'Booking cancelled',
      'Thanks for letting us know you can''t make ' || s.name || ' on ' ||
      to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon') ||
      '. Your booking has been cancelled and the credit is back in your account.');
  else
    perform _add_late_cancel(b.member_id, b.id, s.name, s.starts_at);
  end if;

  perform _promote_waitlist(b.session_id);
  select * into b from bookings where id = b.id;  -- a first late cancellation gives the credit back
  return b;
end $function$;

-- waiting list offer: Fatima's wording
CREATE OR REPLACE FUNCTION public._promote_waitlist(p_session uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s       record;
  w       record;
  v_until timestamptz;
  v_offer int;
  v_price int;
  v_has   boolean;
  offered int := 0;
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

    v_until := least(now() + make_interval(mins => v_offer), s.starts_at);
    v_has := _usable_credits(w.member_id, s.starts_at) >= s.credits_cost;
    update bookings set status = 'cancelled', updated_at = now() where id = w.id;
    insert into seat_holds (session_id, member_id, reason, expires_at)
    values (p_session, w.member_id, 'waitlist', v_until)
    on conflict (session_id, member_id) do update set reason = 'waitlist', expires_at = excluded.expires_at;
    insert into notifications (member_id, session_id, kind, title, body)
    values (w.member_id, p_session, 'waitlist', 'A space has opened up!',
      'A space opened in ' || s.class_name || ' on ' ||
      to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') ||
      '. We''re holding it for you until ' || to_char(v_until at time zone 'Europe/London', 'HH24:MI') ||
      case when v_has
        then '. Open the app to accept it. Nothing is taken unless you do.'
        else '. Open the app to pay £' || to_char(v_price / 100.0, 'FM990.00') || ' and book.' end ||
      ' If we don''t hear from you, it goes to the next person.');
    offered := offered + 1;
  end loop;
  return offered;
end $function$;
