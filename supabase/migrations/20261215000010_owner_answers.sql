-- Fatima's answers, December 2026.

-- 1. Spaces per class type: Boxing & Endurance ("Boxfit") 20, Strength & Conditioning 7.
--    She changes these in the dashboard (Settings → Class types). Changing a type's spaces
--    updates its weekly slots and every upcoming class of that type. A single class can still
--    be changed on its own page afterwards.
alter table public.class_types add column capacity int not null default 7 check (capacity > 0);

create function public._class_type_capacity_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.capacity is distinct from old.capacity then
    update timetable_slots set capacity = new.capacity where class_type_id = new.id;
    -- raising capacity on a session fills spaces from the waiting list (sessions trigger)
    update sessions set capacity = new.capacity
      where class_type_id = new.id and starts_at > now() and not cancelled;
  end if;
  return new;
end $$;
create trigger class_types_capacity after update of capacity on public.class_types
  for each row execute function public._class_type_capacity_changed();

update public.class_types set capacity = 20 where name = 'Boxing & Endurance';
update public.class_types set capacity = 7 where name = 'Strength & Conditioning';

-- 2. No-shows: every missed class takes one credit off next month's allowance.
--    No warnings first. Late cancellations are not penalised beyond losing that class's credit.
update public.settings set noshow_credit_penalty = 1, noshow_free_strikes = 0, strike_expiry_months = 0;

-- 3. Prices (already in the seed): Bronze £46 / 4, Silver £80 / 8, Gold £90 / 12, PAYG £13.
--    Unused credits roll over for one month: credit_valid_months = 2 (the month paid for, plus the next).
update public.settings set payg_price_pence = 1300, credit_valid_months = 2;

-- 4. Messages about missed classes no longer talk about strikes (the record is still kept
--    so the penalty can be tracked and given back).
create or replace function public._add_strike(p_member uuid, p_booking uuid, p_class text, p_at timestamptz)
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
  perform _notify(p_member, 'Missed class',
    'You were marked as not attending ' || p_class || ' on ' || v_when ||
    ' without cancelling, so the credit for that class has been used' ||
    case when v_pen > 0
      then ', and ' || v_pen || case when v_pen = 1 then ' credit' else ' credits' end || ' will come off next month.'
      when v_before < v_free then '. This one is a warning, so nothing else has been taken.'
      else '.'
    end ||
    ' If you can''t make a class, please cancel it in the app.');
  return st;
end $$;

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
  perform _notify(st.member_id, 'Missed class removed',
    'Missing ' || st.class_name || ' on ' ||
    to_char(st.class_at at time zone 'Europe/London', 'Dy DD Mon') || ' has been taken off your record' ||
    case when st.penalty > 0 and not st.waived then ', and the extra credit won''t be taken' else '' end || '.');
end $$;
