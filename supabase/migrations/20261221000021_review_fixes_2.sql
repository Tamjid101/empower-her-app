-- Fixes from a second code review (Dec 2026).

-- 1. Two late cancellations at the same moment can't both count as "the first this month".
create or replace function public._add_late_cancel(p_member uuid, p_booking uuid, p_class text, p_at timestamptz) returns public.strikes
language plpgsql security definer set search_path = public as $$
declare v_before int; v_free int; v_pen int; st strikes; v_when text; v_first boolean; b bookings;
begin
  -- one at a time per member, so two late cancellations at once can't both be "the first"
  perform 1 from profiles where id = p_member for update;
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

-- 2. Remember when excusing a late cancellation gave the credit back (older excuses didn't),
--    so her history says the right thing.
alter table public.strikes add column excuse_refunded boolean not null default false;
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
      update strikes set excuse_refunded = true where id = p_strike;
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

-- 3. Milestones: if several classes are marked attended at once (e.g. two finish together),
--    the count can jump past 25. Record every milestone reached that isn't recorded yet.
create or replace function public._check_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int; m int;
begin
  if new.status = 'attended' and old.status is distinct from 'attended' then
    select count(*) into v_n from bookings where member_id = new.member_id and status = 'attended';
    foreach m in array array[25, 50, 100, 200] loop
      exit when m > v_n;
      insert into member_milestones (member_id, classes) values (new.member_id, m) on conflict do nothing;
      if found then
        perform _notify(new.member_id, m || ' classes!',
          'You''ve completed ' || m || ' classes with Empower Her. That''s something to be proud of. Keep going!');
      end if;
    end loop;
  end if;
  return new;
end $$;
