-- "Informed" on the class register: the member let the studio know she couldn't come.
-- Fatima marks it and says when she was told; her 24-hour rule then applies:
--   told 24 hours or more before class -> the booking is cancelled and the credit comes back;
--   told later -> it's a late cancellation (credit used; the first each month is a warning,
--   then extra credits off next month, which she can still excuse).
-- Tapping Attended or No-show afterwards undoes it.

alter table public.bookings add column informed boolean not null default false;

create function public.admin_mark_informed(p_booking uuid, p_in_time boolean) returns public.bookings
language plpgsql security definer set search_path = public as $$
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
  return b;
end $$;
revoke all on function public.admin_mark_informed(uuid, boolean) from public, anon;
grant execute on function public.admin_mark_informed(uuid, boolean) to authenticated;

-- Attended / No-show also undo "Informed"
CREATE OR REPLACE FUNCTION public.admin_set_attendance(p_booking uuid, p_attended boolean)
 RETURNS bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b bookings; s record; v_strike uuid;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found then raise exception 'booking_not_found'; end if;
  if b.status not in ('booked','attended','no_show') and not (b.status = 'cancelled' and b.informed) then
    raise exception 'not_booked';
  end if;
  select se.starts_at, ct.name into s from sessions se join class_types ct on ct.id = se.class_type_id
   where se.id = b.session_id;

  -- undoing "Informed": the credit given back is taken again, or the late cancellation goes
  if b.status = 'cancelled' then
    if b.credit_refunded and b.credits_spent > 0 then
      perform _change_credits(b.member_id, -b.credits_spent, 'informed_undone', b.id);
    end if;
    select id into v_strike from strikes where booking_id = b.id;
    if v_strike is not null then
      perform _undo_strike_penalty(v_strike);
      delete from strikes where id = v_strike;
      v_strike := null;
    end if;
    update bookings set status = case when s.starts_at < now() then 'attended' else 'booked' end,
           informed = false, credit_refunded = false, updated_at = now()
     where id = b.id returning * into b;
  end if;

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
end $function$;
