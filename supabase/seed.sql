-- Starting data for Empower Her Club.
-- Plans and prices are Fatima's (December 2026). Pay as you go (£13) is in Settings.
-- The weekly timetable below is a SAMPLE until she sends the real one: change it in the dashboard (Timetable).

insert into public.tiers (name, monthly_credits, price_pence, sort_order) values
  ('Bronze', 4,  4600, 1),
  ('Silver', 8,  8000, 2),
  ('Gold',  12,  9000, 3)
on conflict (name) do update set monthly_credits = excluded.monthly_credits, price_pence = excluded.price_pence;

insert into public.class_types (name, description, colour, duration_min) values
  ('Strength & Conditioning', 'Lift weights to build muscle, improve bone density and boost fitness, coached in a small group.', '#E41F90', 60),
  ('Boxfit',                  'High-energy sessions combining boxing technique, cardio and stamina.',                            '#FFD166', 45)
on conflict (name) do nothing;

insert into public.trainers (name, bio)
select 'Fatima', 'Founder and head coach of Empower Her Club.'
where not exists (select 1 from public.trainers where name = 'Fatima');

-- SAMPLE week (0 = Sunday), replaced by the real timetable
insert into public.timetable_slots (weekday, start_time, class_type_id, trainer_id)
select s.wd, s.t::time, ct.id, (select id from public.trainers where name = 'Fatima')
from (values
  (1,'09:30','Strength & Conditioning'),(1,'19:00','Boxfit'),
  (2,'09:30','Boxfit'),(2,'19:00','Strength & Conditioning'),
  (3,'09:30','Strength & Conditioning'),(3,'19:00','Boxfit'),
  (4,'09:30','Boxfit'),(4,'19:00','Strength & Conditioning'),
  (6,'09:00','Strength & Conditioning'),(6,'10:15','Boxfit')
) as s(wd, t, ct_name)
join public.class_types ct on ct.name = s.ct_name
where not exists (select 1 from public.timetable_slots);

select public.generate_sessions(4);
