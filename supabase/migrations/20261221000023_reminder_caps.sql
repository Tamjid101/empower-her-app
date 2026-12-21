-- Fatima's wording for the reminder shortly before class.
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
  select b.member_id, se.id, 'reminder', 'Get ready to feel EMPOWERED!',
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
