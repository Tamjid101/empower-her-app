-- Fatima's real classes, from her Bookwhen page (December 2026).
-- On a fresh database this does nothing (seed.sql adds the same data after migrations run).
-- On a database that already has the starting data, it brings it up to date.

update public.class_types set
  description  = 'Classes are fast-paced, full-body workouts designed to improve strength, endurance, and fitness. We combine short bursts of intense exercises to build muscle and boost metabolism. Using dumbbells, kettlebells, and resistance equipment we enhance strength training while keeping the heart rate high. Ladies only. Suitable for all levels.',
  duration_min = 60
where name = 'Strength & Conditioning';

update public.class_types set
  name         = 'Boxing & Endurance',
  description  = 'A high-energy workout that combines boxing techniques with strength and cardio training. We incorporate pad work along with weighted movements using dumbbells and kettlebells to build power and endurance. This class improves coordination, boosts fitness levels and relieves stress in a fun, empowering way. Ladies only. Suitable for all levels.',
  duration_min = 60
where name = 'Boxfit'
  and not exists (select 1 from public.class_types where name = 'Boxing & Endurance');

update public.venues set address = 'Private Studio Gym, Broadmead Road, Woodford Green IG8 0AX. Street parking, no restrictions.'
where name = 'Woodford studio' and address = 'Private Studio Gym, Woodford IG8 0AX';

-- Swap the sample week for her usual week, but only if nobody has changed the sample yet.
do $$
declare
  sample text := '1 09:30,1 19:00,2 09:30,2 19:00,3 09:30,3 19:00,4 09:30,4 19:00,6 09:00,6 10:15';
  current_week text;
  fatima uuid := (select id from public.trainers where name = 'Fatima' limit 1);
begin
  select string_agg(weekday || ' ' || to_char(start_time, 'HH24:MI'), ',' order by weekday, start_time)
    into current_week from public.timetable_slots;
  if current_week is distinct from sample then return; end if;

  -- future classes made from the sample week that nobody has booked go; booked ones stay
  delete from public.sessions s
   where s.slot_id is not null and s.starts_at > now()
     and not exists (select 1 from public.bookings b where b.session_id = s.id);
  delete from public.timetable_slots;

  insert into public.timetable_slots (weekday, start_time, class_type_id, trainer_id)
  select w.wd, w.t::time, ct.id, fatima
  from (values
    (1,'09:00','Strength & Conditioning'),(1,'12:00','Strength & Conditioning'),
    (2,'09:00','Strength & Conditioning'),(2,'19:30','Strength & Conditioning'),
    (3,'09:00','Strength & Conditioning'),
    (4,'09:00','Strength & Conditioning'),(4,'12:00','Boxing & Endurance'),(4,'19:30','Strength & Conditioning'),
    (5,'09:00','Strength & Conditioning'),
    (6,'09:00','Boxing & Endurance')
  ) as w(wd, t, ct_name)
  join public.class_types ct on ct.name = w.ct_name;

  perform public.generate_sessions(4);
end $$;
