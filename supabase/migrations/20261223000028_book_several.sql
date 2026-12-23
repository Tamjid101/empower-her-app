-- Book several classes in one go (tick, tick, book). Each class is booked on its own, in date
-- order, so one that can't be booked (full credits, already booked...) doesn't stop the rest.
-- Returns what happened to each: 'booked', 'waitlist', or the reason it couldn't be booked.
create function public.book_classes(p_sessions uuid[]) returns table (session_id uuid, result text)
language plpgsql security definer set search_path = public as $$
declare s record; b bookings;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_sessions, 1), 0) > 30 then raise exception 'too_many'; end if;
  perform _check_bookings_open(auth.uid());
  for s in select se.id from sessions se where se.id = any (p_sessions) order by se.starts_at loop
    begin
      b := _book(auth.uid(), s.id);
      session_id := s.id; result := b.status;
    exception when others then
      session_id := s.id; result := sqlerrm;
    end;
    return next;
  end loop;
end $$;
revoke all on function public.book_classes(uuid[]) from public, anon;
grant execute on function public.book_classes(uuid[]) to authenticated;
