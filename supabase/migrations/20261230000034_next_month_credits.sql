-- Next month's credits (Fatima, 30 Dec): members are a month ahead, but next month's credits can only
-- be used for classes from when that month starts (her next payment date), so nobody goes over her
-- monthly allowance. Rolled-over credits work as before. Holiday Mode (set by the studio, per member)
-- lets her use next month's credits early; whatever she uses simply isn't there next month.

alter table public.credit_lots add column usable_from timestamptz;   -- null: usable now
alter table public.profiles add column holiday_mode boolean not null default false;

-- credits she can use for a class at p_at (or now)
create or replace function public._usable_credits(p_member uuid, p_at timestamptz default now()) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(remaining), 0)::int from credit_lots
   where member_id = p_member and remaining > 0
     and (expires_at is null or expires_at > greatest(p_at, now()))
     and (usable_from is null or usable_from <= greatest(p_at, now())
          or exists (select 1 from profiles where id = p_member and holiday_mode))
$$;

-- every credit still valid at p_at, whenever it can be used from (to explain a refusal)
create function public._credits_any_time(p_member uuid, p_at timestamptz) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(remaining), 0)::int from credit_lots
   where member_id = p_member and remaining > 0 and (expires_at is null or expires_at > greatest(p_at, now()))
$$;
revoke all on function public._credits_any_time(uuid, timestamptz) from public, anon, authenticated;

drop function public._change_credits(uuid, integer, text, uuid);
CREATE OR REPLACE FUNCTION public._change_credits(p_member uuid, p_delta integer, p_reason text, p_booking uuid DEFAULT NULL::uuid, p_usable_from timestamptz DEFAULT NULL)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_at      timestamptz := now();
  v_need    int;
  v_take    int;
  v_back    int := 0;
  v_balance int;
  v_months  int;
  l         record;
  u         record;
  v_holiday boolean;
begin
  perform 1 from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;
  select credit_valid_months into v_months from settings;
  select holiday_mode into v_holiday from profiles where id = p_member;

  if p_delta < 0 then
    if p_booking is not null then
      select greatest(se.starts_at, now()) into v_at
        from bookings b join sessions se on se.id = b.session_id where b.id = p_booking;
      v_at := coalesce(v_at, now());
    end if;
    v_need := -p_delta;
    for l in select * from credit_lots
              where member_id = p_member and remaining > 0 and (expires_at is null or expires_at > v_at)
                -- next month's credits only for classes from when they start (unless she's on Holiday Mode)
                and (p_booking is null or usable_from is null or usable_from <= v_at or v_holiday)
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
      insert into credit_lots (member_id, source, granted, remaining, expires_at, usable_from)
      values (p_member,
              case when p_reason in ('monthly_allocation', 'starting_credits', 'advance_credits') then 'membership'
                   when p_reason = 'payg' then 'payg'
                   when p_reason = 'refund' then 'refund'
                   else 'adjustment' end,
              p_delta - v_back, p_delta - v_back,
              case when (select membership_status from profiles where id = p_member) = 'paused' then null
                   else greatest(coalesce(p_usable_from, now()), now()) + make_interval(months => v_months) end,
              case when p_usable_from > now() then p_usable_from end);
    end if;
  end if;

  v_balance := _usable_credits(p_member);
  update profiles set credits = v_balance where id = p_member;
  if p_delta <> 0 then
    insert into credit_ledger (member_id, delta, balance, reason, booking_id)
    values (p_member, p_delta, v_balance, p_reason, p_booking);
  end if;
  return v_balance;
end $function$
;
revoke all on function public._change_credits(uuid, integer, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public._change_credits(uuid, integer, text, uuid, timestamptz) to service_role;
CREATE OR REPLACE FUNCTION public.grant_period_credits(p_member uuid, p_tier uuid, p_reactivate boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_amount int; v_pen int; v_bal int; v_prev timestamptz; v_from timestamptz;
begin
  select monthly_credits into v_amount from tiers where id = p_tier;
  if v_amount is null then raise exception 'tier_not_found'; end if;
  select pending_penalty into v_pen from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;
  if p_reactivate then
    if (select membership_status from profiles where id = p_member) = 'paused' then
      perform _set_paused(p_member, false);
    end if;
    update profiles set tier_id = p_tier, membership_status = 'active', pending_penalty = 0 where id = p_member;
  else
    update profiles set pending_penalty = 0 where id = p_member;
  end if;
  -- a month ahead: if her last monthly credits were for a month that hasn't started yet (or has just
  -- started), these are for the month after it
  select max(usable_from) into v_prev from credit_lots
   where member_id = p_member and source = 'membership' and usable_from is not null and granted_at > now() - interval '75 days';
  v_from := v_prev + interval '1 month';
  if v_from <= now() then v_from := null; end if;
  if v_from > now() + interval '62 days' then v_from := now() + interval '1 month'; end if;
  v_bal := _change_credits(p_member, v_amount, 'monthly_allocation', null, v_from);
  if v_pen > 0 and v_bal > 0 then
    v_bal := _change_credits(p_member, -least(v_pen, v_bal), 'no_show_penalty');
  end if;
  update strikes set penalty_applied = true
   where member_id = p_member and penalty > 0 and not waived and not penalty_applied;
  return v_bal;
end $function$
;
CREATE OR REPLACE FUNCTION public._book(p_member uuid, p_session uuid)
 RETURNS bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      if _credits_any_time(p_member, s.starts_at) >= s.credits_cost then raise exception 'credits_next_month'; end if;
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
end $function$
;

-- starting credits: her share until her first payment in the app (usable now), and next month's credits
-- in advance (usable for classes from her next payment date)
create or replace function public._grant_starting_credits(p_member uuid, p_credits int, p_monthly int, p_next date) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_share int := greatest(p_credits - p_monthly, 0); v_adv int := least(greatest(p_credits, 0), p_monthly); v_day text;
begin
  insert into starting_credit_grants (member_id, credits, monthly, next_charge)
  values (p_member, greatest(p_credits, 0), p_monthly, p_next)
  on conflict (member_id) do nothing;
  if not found then return false; end if;   -- already given
  if v_share > 0 then perform _change_credits(p_member, v_share, 'starting_credits'); end if;
  if v_adv > 0 then perform _change_credits(p_member, v_adv, 'advance_credits', null, (p_next::timestamp at time zone 'Europe/London')); end if;
  if p_credits > 0 then
    v_day := trim(to_char(p_next, 'FMDD')) ||
             case when extract(day from p_next) in (11, 12, 13) then 'th'
                  when extract(day from p_next)::int % 10 = 1 then 'st'
                  when extract(day from p_next)::int % 10 = 2 then 'nd'
                  when extract(day from p_next)::int % 10 = 3 then 'rd' else 'th' end ||
             ' ' || trim(to_char(p_next, 'FMMonth'));
    -- in the app and by push; no email (keeps launch-day email volume down)
    insert into notifications (member_id, kind, title, body, send_email)
    values (p_member, 'credits', 'Your credits are in',
            case when v_share > 0 then 'We''ve added ' || v_share || ' credit' || case when v_share = 1 then '' else 's' end ||
                   ' to use now, until your payment on ' || v_day || ', and ' else 'We''ve added ' end ||
            'next month''s ' || v_adv || ' credit' || case when v_adv = 1 then '' else 's' end ||
            ' in advance, for classes from ' || v_day || '. From then on, each monthly payment tops you up for the month ahead.',
            false);
  end if;
  return true;
end $$;
revoke all on function public._grant_starting_credits(uuid, int, int, date) from public, anon, authenticated;
grant execute on function public._grant_starting_credits(uuid, int, int, date) to service_role;

-- the studio switches Holiday Mode on or off for a member
create function public.admin_set_holiday_mode(p_member uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  perform 1 from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;
  if (select holiday_mode from profiles where id = p_member) = coalesce(p_on, false) then return; end if;
  update profiles set holiday_mode = coalesce(p_on, false) where id = p_member;
  update profiles set credits = _usable_credits(p_member) where id = p_member;
  if p_on then
    perform _notify(p_member, 'Holiday Mode is on',
      'You can now use next month''s credits for classes this month. Any you use now won''t be there next month.');
  end if;
end $$;
revoke all on function public.admin_set_holiday_mode(uuid, boolean) from public, anon;
grant execute on function public.admin_set_holiday_mode(uuid, boolean) to authenticated;

-- hourly: as next month's credits start, they join her balance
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

  update profiles p set credits = _usable_credits(p.id)
   where p.id in (select member_id from credit_lots where remaining > 0 and usable_from > now() - interval '3 hours' and usable_from <= now())
     and p.credits <> _usable_credits(p.id);
  return n;
end $$;
