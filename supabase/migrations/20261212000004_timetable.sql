-- Empower Her Club: the weekly timetable.
-- She sets the regular week once; classes are created from it a few weeks ahead.
-- One-off classes can still be added straight into sessions from the dashboard.

create table public.timetable_slots (
  id             uuid primary key default gen_random_uuid(),
  weekday        int  not null check (weekday between 0 and 6),  -- 0 = Sunday
  start_time     time not null,                                  -- UK local time
  class_type_id  uuid not null references public.class_types(id),
  trainer_id     uuid references public.trainers(id),
  capacity       int  not null default 7 check (capacity > 0),
  location       text not null default 'Woodford studio',
  active         boolean not null default true
);
alter table public.timetable_slots enable row level security;
create policy timetable_slots_read on public.timetable_slots for select to authenticated using (true);
create policy timetable_slots_admin on public.timetable_slots for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.timetable_slots from anon;

-- which slot a class came from, so it is only created once
alter table public.sessions add column slot_id uuid references public.timetable_slots(id) on delete set null;
create unique index sessions_slot_once on public.sessions (slot_id, starts_at) where slot_id is not null;

-- create classes for the next p_weeks weeks from the active timetable (skips ones that exist)
create function public.generate_sessions(p_weeks int default 4)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is not null and not is_admin() then raise exception 'not_allowed'; end if;
  with days as (
    select (now() at time zone 'Europe/London')::date + i as d
      from generate_series(0, p_weeks * 7 - 1) i
  ), ins as (
    insert into sessions (class_type_id, trainer_id, starts_at, capacity, location, slot_id)
    select ts.class_type_id, ts.trainer_id,
           (days.d + ts.start_time) at time zone 'Europe/London',
           ts.capacity, ts.location, ts.id
      from timetable_slots ts
      join days on extract(dow from days.d) = ts.weekday
     where ts.active
       and (days.d + ts.start_time) at time zone 'Europe/London' > now()
    on conflict (slot_id, starts_at) where slot_id is not null do nothing
    returning 1)
  select count(*)::int into n from ins;
  return n;
end $$;
revoke execute on function public.generate_sessions(int) from public, anon;
grant execute on function public.generate_sessions(int) to authenticated;

-- scheduled jobs (Supabase: enable the pg_cron extension in Database > Extensions first)
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('generate-sessions', '15 2 * * *', 'select public.generate_sessions(4)');
    perform cron.schedule('close-finished-classes', '*/15 * * * *', 'select public.close_finished_classes()');
  end if;
end $$;
