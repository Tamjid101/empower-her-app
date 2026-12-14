-- Starting data for Empower Her Club.
-- Plans and prices are Fatima's (December 2026). Pay as you go (£13) is in Settings.
-- Spaces: Strength & Conditioning 7, Boxing & Endurance 20 (she changes these in Settings → Class types).

insert into public.tiers (name, monthly_credits, price_pence, sort_order) values
  ('Bronze', 4,  4600, 1),
  ('Silver', 8,  8000, 2),
  ('Gold',  12,  9000, 3)
on conflict (name) do update set monthly_credits = excluded.monthly_credits, price_pence = excluded.price_pence;

-- Class descriptions are Fatima's own, from her Bookwhen page.
insert into public.class_types (name, description, colour, duration_min, capacity) values
  ('Strength & Conditioning', 'Classes are fast-paced, full-body workouts designed to improve strength, endurance, and fitness. We combine short bursts of intense exercises to build muscle and boost metabolism. Using dumbbells, kettlebells, and resistance equipment we enhance strength training while keeping the heart rate high. Ladies only. Suitable for all levels.', '#E41F90', 60, 7),
  ('Boxing & Endurance',      'A high-energy workout that combines boxing techniques with strength and cardio training. We incorporate pad work along with weighted movements using dumbbells and kettlebells to build power and endurance. This class improves coordination, boosts fitness levels and relieves stress in a fun, empowering way. Ladies only. Suitable for all levels.', '#FFD166', 60, 20)
on conflict (name) do nothing;

insert into public.trainers (name, bio)
select 'Fatima', 'Founder and head coach of Empower Her Club.'
where not exists (select 1 from public.trainers where name = 'Fatima');

-- Her usual week, from her Bookwhen timetable (December 2026). 0 = Sunday.
-- Her days shift a little week to week: she changes it in the dashboard (Timetable).
insert into public.timetable_slots (weekday, start_time, class_type_id, trainer_id, capacity)
select s.wd, s.t::time, ct.id, (select id from public.trainers where name = 'Fatima'), ct.capacity
from (values
  (1,'09:00','Strength & Conditioning'),(1,'12:00','Strength & Conditioning'),
  (2,'09:00','Strength & Conditioning'),(2,'19:30','Strength & Conditioning'),
  (3,'09:00','Strength & Conditioning'),
  (4,'09:00','Strength & Conditioning'),(4,'12:00','Boxing & Endurance'),(4,'19:30','Strength & Conditioning'),
  (5,'09:00','Strength & Conditioning'),
  (6,'09:00','Boxing & Endurance')
) as s(wd, t, ct_name)
join public.class_types ct on ct.name = s.ct_name
where not exists (select 1 from public.timetable_slots);

select public.generate_sessions(4);
