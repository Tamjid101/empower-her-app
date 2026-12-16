-- Fatima's booking terms (Dec 2026):
-- 1. Cancel 24h+ before: credit back.
-- 2. Late cancellation (< 24h): the first each calendar month is recorded as a strike; each further
--    one that month takes 1 credit off the following month (Fatima can excuse it).
-- 3. No-show: the class credit is lost, nothing more.
-- 4. Members can move a booking up to 24h before; later moves are up to the coach.

alter table public.settings
  add column late_cancel_free_per_month  int not null default 1 check (late_cancel_free_per_month >= 0),
  add column late_cancel_credit_penalty  int not null default 1 check (late_cancel_credit_penalty >= 0);
update public.settings set noshow_credit_penalty = 0, noshow_free_strikes = 0;

alter table public.strikes
  add column kind text not null default 'no_show' check (kind in ('no_show', 'late_cancel'));

-- no-show warnings count only no-shows
create or replace function public._active_strikes(p_member uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from strikes st, settings se
   where st.member_id = p_member and st.kind = 'no_show' and st.removed_at is null
     and (se.strike_expiry_months = 0 or st.created_at > now() - make_interval(months => se.strike_expiry_months));
$$;

-- a late cancellation by the member: a strike, and a credit off next month after the free ones
create function public._add_late_cancel(p_member uuid, p_booking uuid, p_class text, p_at timestamptz)
returns public.strikes language plpgsql security definer set search_path = public as $$
declare v_before int; v_free int; v_pen int; st strikes; v_when text;
begin
  select count(*) into v_before from strikes
   where member_id = p_member and kind = 'late_cancel' and removed_at is null
     and date_trunc('month', created_at at time zone 'Europe/London') = date_trunc('month', now() at time zone 'Europe/London');
  select late_cancel_free_per_month, late_cancel_credit_penalty into v_free, v_pen from settings;
  if v_before < v_free then v_pen := 0; end if;
  insert into strikes (member_id, booking_id, class_name, class_at, penalty, kind)
  values (p_member, p_booking, p_class, p_at, v_pen, 'late_cancel') returning * into st;
  if v_pen > 0 then
    update profiles set pending_penalty = pending_penalty + v_pen where id = p_member;
  end if;
  v_when := to_char(p_at at time zone 'Europe/London', 'Dy DD Mon');
  perform _notify(p_member, 'Late cancellation',
    'You cancelled ' || p_class || ' on ' || v_when || ' less than 24 hours before it started, so the credit for that class has been used' ||
    case when v_pen > 0
      then ', and as it''s not your first late cancellation this month, ' || v_pen ||
           case when v_pen = 1 then ' credit' else ' credits' end || ' will come off next month.'
      else '. This is recorded as a strike. Any further late cancellations this month will take a credit off next month.'
    end);
  return st;
end $$;

-- cancel: as before, plus the late-cancellation strike when the member cancels inside the window
-- (when the studio cancels for her, that's the coach's call and no strike is recorded)
create or replace function public.cancel_booking(p_booking uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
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
  return b;
end $$;

-- move to another class: members up to the cancellation window; after that it's the studio's call
create or replace function public.reschedule_booking(p_booking uuid, p_new_session uuid)
returns public.bookings language plpgsql security definer set search_path = public as $$
declare b bookings; nb bookings; v_start timestamptz; v_window int;
begin
  select * into b from bookings where id = p_booking;
  if not found or b.member_id <> auth.uid() then raise exception 'booking_not_found'; end if;
  if b.session_id = p_new_session then raise exception 'already_booked'; end if;
  if b.status = 'booked' then
    select starts_at into v_start from sessions where id = b.session_id;
    select cancel_window_hours into v_window from settings;
    if now() > v_start - make_interval(hours => v_window) then raise exception 'reschedule_too_late'; end if;
  end if;
  perform cancel_booking(p_booking);     -- refunds the credit and fills the old spot
  nb := book_class(p_new_session);       -- books, or joins the waiting list if full
  return nb;
end $$;

-- excusing: the right words for each kind
create or replace function public.admin_remove_strike(p_strike uuid) returns void
language plpgsql security definer set search_path = public as $$
declare st strikes;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into st from strikes where id = p_strike for update;
  if not found then raise exception 'strike_not_found'; end if;
  if st.removed_at is not null then return; end if;
  perform _undo_strike_penalty(p_strike);
  update strikes set removed_at = now() where id = p_strike;
  if st.kind = 'late_cancel' then
    perform _notify(st.member_id, 'Late cancellation excused',
      'Your late cancellation of ' || st.class_name || ' on ' ||
      to_char(st.class_at at time zone 'Europe/London', 'Dy DD Mon') || ' has been excused' ||
      case when st.penalty > 0 and not st.waived then ', and the extra credit won''t be taken' else '' end || '.');
  else
    perform _notify(st.member_id, 'Missed class removed',
      'Missing ' || st.class_name || ' on ' ||
      to_char(st.class_at at time zone 'Europe/London', 'Dy DD Mon') || ' has been taken off your record' ||
      case when st.penalty > 0 and not st.waived then ', and the extra credit won''t be taken' else '' end || '.');
  end if;
end $$;

revoke execute on function public._add_late_cancel(uuid,uuid,text,timestamptz) from public, anon, authenticated;
