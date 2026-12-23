-- Launch countdown: members can sign up before launch, but booking opens at a set time
-- (1 Jan 2027, midnight UK time). Studio admins can always book. Clear it to open bookings now.
alter table public.settings add column bookings_open_at timestamptz;
update public.settings set bookings_open_at = '2027-01-01 00:00:00 Europe/London';

create function public._check_bookings_open(p_member uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if (select bookings_open_at from settings) > now()
     and coalesce((select role from profiles where id = p_member), 'member') <> 'admin' then
    raise exception 'bookings_not_open';
  end if;
end $$;
revoke all on function public._check_bookings_open(uuid) from public, anon, authenticated;

create or replace function public.book_class(p_session uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  perform _check_bookings_open(auth.uid());
  return _book(auth.uid(), p_session);
end $$;

-- pay as you go: same rule before taking anyone to the payment page
CREATE OR REPLACE FUNCTION public.start_payg_hold(p_member uuid, p_session uuid)
 RETURNS TABLE(price_pence integer, class_name text, starts_at timestamp with time zone, hold_until timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s record; v_until timestamptz;
begin
  select se.*, ct.name as cname into s
    from sessions se join class_types ct on ct.id = se.class_type_id where se.id = p_session for update of se;
  if not found then raise exception 'class_not_found'; end if;
  perform _check_bookings_open(p_member);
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
end $function$;

-- the opening time, for the countdown on the sign-in screen (before anyone is signed in)
create function public.bookings_open_at() returns timestamptz
language sql stable security definer set search_path = public as $$
  select bookings_open_at from settings;
$$;
grant execute on function public.bookings_open_at() to anon, authenticated;
