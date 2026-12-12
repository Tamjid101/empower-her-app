-- Starting data for Empower Her Club.
-- Tier credits and prices are PLACEHOLDERS: change them in the dashboard (Memberships).
-- The timetable below is a sample week: replace it with the real one in the dashboard (Timetable).

insert into public.tiers (name, monthly_credits, price_pence, sort_order) values
  ('Bronze', 4,  0, 1),
  ('Silver', 8,  0, 2),
  ('Gold',  12,  0, 3)
on conflict (name) do nothing;

insert into public.class_types (name, description, colour, duration_min) values
  ('Strength & Conditioning', 'Lift weights to build muscle, improve bone density and boost fitness, coached in a small group.', '#E41F90', 60),
  ('Boxing & Endurance',      'High-energy sessions combining boxing technique, cardio and stamina.',                            '#FFD166', 45),
  ('Functional Movement',     'Ropes, carries, steps and conditioning for strength you use every day.',                          '#B69CFF', 45)
on conflict (name) do nothing;

insert into public.trainers (name, bio)
select 'Fatima', 'Founder and head coach of Empower Her Club.'
where not exists (select 1 from public.trainers where name = 'Fatima');

-- sample week (0 = Sunday)
insert into public.timetable_slots (weekday, start_time, class_type_id, trainer_id)
select s.wd, s.t::time, ct.id, (select id from public.trainers where name = 'Fatima')
from (values
  (1,'06:30','Strength & Conditioning'),(1,'09:30','Functional Movement'),(1,'18:30','Strength & Conditioning'),(1,'19:30','Boxing & Endurance'),
  (2,'06:30','Boxing & Endurance'),(2,'10:00','Strength & Conditioning'),(2,'18:30','Functional Movement'),(2,'19:30','Strength & Conditioning'),
  (3,'06:30','Strength & Conditioning'),(3,'09:30','Boxing & Endurance'),(3,'18:30','Strength & Conditioning'),(3,'19:30','Functional Movement'),
  (4,'06:30','Functional Movement'),(4,'10:00','Strength & Conditioning'),(4,'18:30','Boxing & Endurance'),(4,'19:30','Strength & Conditioning'),
  (5,'06:30','Strength & Conditioning'),(5,'09:30','Functional Movement'),(5,'17:30','Boxing & Endurance'),(5,'18:30','Strength & Conditioning'),
  (6,'08:30','Strength & Conditioning'),(6,'09:45','Boxing & Endurance'),(6,'11:00','Functional Movement')
) as s(wd, t, ct_name)
join public.class_types ct on ct.name = s.ct_name
where not exists (select 1 from public.timetable_slots);

select public.generate_sessions(4);
