-- Fatima's wording for the class reminder: "Get ready to feel empowered" instead of "Class soon".
create or replace function public.queue_reminders() returns integer
language sql security definer set search_path = public as $$
  with due as (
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
    on conflict (member_id, session_id) where kind = 'reminder' do nothing
    returning 1)
  select count(*)::int from due;
$$;
