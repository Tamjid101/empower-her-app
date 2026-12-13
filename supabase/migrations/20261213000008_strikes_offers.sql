-- Empower Her Club: no-show strikes and waiting-list offers members accept.
--
-- No-shows: each one is a strike. The first (by default) is a warning; from then on each
-- no-show also takes credits off the next month. Fatima can remove a strike or cancel its
-- penalty. Waiting list: nobody is booked in automatically any more. The next person is
-- offered the space and has a set time to accept it before it goes to the next person.

-- ---------- settings ----------
alter table public.settings
  add column noshow_free_strikes  int not null default 1 check (noshow_free_strikes >= 0),  -- warnings before penalties
  add column strike_expiry_months int not null default 0 check (strike_expiry_months >= 0); -- 0 = strikes never expire
alter table public.settings alter column waitlist_offer_minutes set default 120;
update public.settings set waitlist_offer_minutes = 120 where waitlist_offer_minutes = 60;

-- ---------- strikes ----------
create table public.strikes (
  id              uuid primary key default gen_random_uuid(),
  member_id       uuid not null references public.profiles(id) on delete cascade,
  booking_id      uuid unique references public.bookings(id) on delete set null,
  class_name      text not null default '',
  class_at        timestamptz,
  penalty         int  not null default 0 check (penalty >= 0),  -- credits off next month
  penalty_applied boolean not null default false,                -- already taken at renewal
  waived          boolean not null default false,                -- Fatima cancelled the penalty
  removed_at      timestamptz,                                   -- Fatima removed the strike
  created_at      timestamptz not null default now()
);
create index strikes_member on public.strikes (member_id, created_at);
alter table public.strikes enable row level security;
create policy strikes_read on public.strikes for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.strikes from authenticated, anon;

-- strikes that still count: not removed, and not older than the expiry (if there is one)
create function public._active_strikes(p_member uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from strikes st, settings se
   where st.member_id = p_member and st.removed_at is null
     and (se.strike_expiry_months = 0 or st.created_at > now() - make_interval(months => se.strike_expiry_months))
$$;

-- a no-show: record the strike, set its penalty and tell the member
create function public._add_strike(p_member uuid, p_booking uuid, p_class text, p_at timestamptz)
returns public.strikes language plpgsql security definer set search_path = public as $$
declare v_before int; v_free int; v_pen int; st strikes; v_when text;
begin
  v_before := _active_strikes(p_member);
  select noshow_free_strikes, noshow_credit_penalty into v_free, v_pen from settings;
  if v_before < v_free then v_pen := 0; end if;
  insert into strikes (member_id, booking_id, class_name, class_at, penalty)
  values (p_member, p_booking, p_class, p_at, v_pen) returning * into st;
  if v_pen > 0 then
    update profiles set pending_penalty = pending_penalty + v_pen where id = p_member;
  end if;
  v_when := to_char(p_at at time zone 'Europe/London', 'Dy DD Mon');
  perform _notify(p_member,
    case when v_pen = 0 then 'Missed class: warning' else 'Missed class: strike ' || (v_before + 1) end,
    'You were marked as not attending ' || p_class || ' on ' || v_when ||
    ' without cancelling, so the credit for that class has been used. ' ||
    case when v_pen = 0
      then 'This is strike ' || (v_before + 1) || ' and counts as a warning, so nothing else has been taken. ' ||
           'From your next missed class, ' || (select noshow_credit_penalty from settings) ||
           ' credit will come off the following month.'
      else 'This is strike ' || (v_before + 1) || ', so ' || v_pen || ' credit will come off next month.'
    end ||
    ' If you can''t make a class, please cancel it in the app.');
  return st;
end $$;

-- give back a strike's penalty: still waiting for renewal, or already taken
create function public._undo_strike_penalty(p_strike uuid) returns void
language plpgsql security definer set search_path = public as $$
declare st strikes;
begin
  select * into st from strikes where id = p_strike for update;
  if not found or st.penalty = 0 or st.waived then return; end if;
  if st.penalty_applied then
    perform _change_credits(st.member_id, st.penalty, 'penalty_reversed');
  else
    update profiles set pending_penalty = greatest(0, pending_penalty - st.penalty) where id = st.member_id;
  end if;
  update strikes set waived = true where id = p_strike;
end $$;

-- Fatima marks a no-show (or undoes one) from the class list in the dashboard
create or replace function public.admin_set_attendance(p_booking uuid, p_attended boolean)
returns public.bookings language plpgsql security definer set search_path = public as $$
declare b bookings; s record; v_strike uuid;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found then raise exception 'booking_not_found'; end if;
  if b.status not in ('booked','attended','no_show') then raise exception 'not_booked'; end if;
  select se.starts_at, ct.name into s from sessions se join class_types ct on ct.id = se.class_type_id
   where se.id = b.session_id;

  if not p_attended and b.status <> 'no_show' then
    update bookings set status = 'no_show', updated_at = now() where id = b.id returning * into b;
    if not exists (select 1 from strikes where booking_id = b.id) then
      perform _add_strike(b.member_id, b.id, s.name, s.starts_at);
    end if;
  elsif p_attended and b.status = 'no_show' then
    update bookings set status = case when s.starts_at < now() then 'attended' else 'booked' end, updated_at = now()
     where id = b.id returning * into b;
    -- a mistake: the strike goes, quietly
    select id into v_strike from strikes where booking_id = b.id;
    if v_strike is not null then
      perform _undo_strike_penalty(v_strike);
      delete from strikes where id = v_strike;
    end if;
  end if;
  return b;
end $$;

-- Fatima removes a strike (it no longer counts) and gives back any penalty
create function public.admin_remove_strike(p_strike uuid) returns void
language plpgsql security definer set search_path = public as $$
declare st strikes;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into st from strikes where id = p_strike for update;
  if not found then raise exception 'strike_not_found'; end if;
  if st.removed_at is not null then return; end if;
  perform _undo_strike_penalty(p_strike);
  update strikes set removed_at = now() where id = p_strike;
  perform _notify(st.member_id, 'Strike removed',
    'The strike for missing ' || st.class_name || ' on ' ||
    to_char(st.class_at at time zone 'Europe/London', 'Dy DD Mon') || ' has been removed' ||
    case when st.penalty > 0 and not st.waived then ', and the extra credit won''t be taken' else '' end || '.');
end $$;

-- Fatima keeps the strike but cancels its credit penalty
create function public.admin_waive_strike_penalty(p_strike uuid) returns void
language plpgsql security definer set search_path = public as $$
declare st strikes;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into st from strikes where id = p_strike for update;
  if not found then raise exception 'strike_not_found'; end if;
  if st.penalty = 0 or st.waived then return; end if;
  perform _undo_strike_penalty(p_strike);
  perform _notify(st.member_id, 'Penalty cancelled',
    'The extra credit for missing ' || st.class_name || ' on ' ||
    to_char(st.class_at at time zone 'Europe/London', 'Dy DD Mon') || ' won''t be taken.');
end $$;

-- new billing period: as before, and the penalties taken are marked as taken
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
  update strikes set penalty_applied = true
   where member_id = p_member and penalty > 0 and not waived and not penalty_applied;
  return v_bal;
end $$;

-- ---------- waiting list: offer the space, the member accepts it ----------
-- Free spaces go to the waiting list, earliest first. Each person is offered the space and it's
-- held for them for waitlist_offer_minutes (or until class starts). Nothing is taken until they
-- accept with a credit or pay. If they don't answer in time, it goes to the next person.
create or replace function public._promote_waitlist(p_session uuid) returns int
language plpgsql security definer set search_path = public as $$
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
    values (w.member_id, p_session, 'waitlist', 'A space is yours if you want it',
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
end $$;

-- scheduled: offers that ran out go to the next person; say so to the one who missed it
create or replace function public.release_expired_holds() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in delete from seat_holds where expires_at <= now() returning session_id, member_id, reason loop
    n := n + 1;
    if r.reason = 'waitlist' then
      insert into notifications (member_id, session_id, kind, title, body)
      select r.member_id, r.session_id, 'waitlist', 'Space offered to someone else',
             'We didn''t hear back about the space in ' || ct.name || ' on ' ||
             to_char(se.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') ||
             ', so it has gone to the next person.'
        from sessions se join class_types ct on ct.id = se.class_type_id
       where se.id = r.session_id and se.starts_at > now() and not se.cancelled;
    end if;
  end loop;
  for r in select distinct se.id from sessions se
            where se.starts_at > now() and not se.cancelled
              and exists (select 1 from bookings b where b.session_id = se.id and b.status = 'waitlist') loop
    perform _promote_waitlist(r.id);
  end loop;
  return n;
end $$;

-- ---------- permissions ----------
revoke execute on function public._active_strikes(uuid), public._add_strike(uuid,uuid,text,timestamptz),
  public._undo_strike_penalty(uuid), public._promote_waitlist(uuid),
  public.release_expired_holds(), public.grant_period_credits(uuid,uuid)
  from public, anon, authenticated;
revoke execute on function public.admin_remove_strike(uuid), public.admin_waive_strike_penalty(uuid),
  public.admin_set_attendance(uuid,boolean) from public, anon;
grant execute on function public.admin_remove_strike(uuid), public.admin_waive_strike_penalty(uuid),
  public.admin_set_attendance(uuid,boolean) to authenticated;
