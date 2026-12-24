-- Empower Me: personal progress tracking.
-- Fatima adds the workout to a class (exercises, a target, what to record). Everyone booked into
-- that class sees it and records their own numbers. The app spots personal bests (PBs) across all
-- their classes and keeps their history. A member's numbers are private to her unless she chooses
-- to share them with her coach. Members only see it once Fatima switches it on in Settings.

alter table public.settings add column progress_enabled boolean not null default false;
alter table public.profiles add column share_progress boolean not null default false;

-- the workout for a class
create table public.class_workouts (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  notes      text not null default '' check (length(notes) <= 1000),
  updated_at timestamptz not null default now()
);

create table public.workout_exercises (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.class_workouts(session_id) on delete cascade,
  position        int  not null default 0,
  name            text not null check (length(btrim(name)) between 1 and 80),
  target          text not null default '' check (length(target) <= 60),       -- e.g. "3 x 10"
  measure         text not null default 'weight' check (measure in ('weight', 'reps', 'time')),
  lower_is_better boolean not null default false                               -- times: faster is better
);
create index workout_exercises_session on public.workout_exercises (session_id, position);

-- what a member recorded for one exercise in one class
create table public.exercise_logs (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.profiles(id) on delete cascade,
  exercise_id  uuid not null references public.workout_exercises(id) on delete cascade,
  session_id   uuid not null references public.sessions(id) on delete cascade,
  exercise_key text not null,      -- the exercise's name, tidied, so "Deadlift" in any class counts together
  exercise_name text not null,
  measure      text not null,
  lower_is_better boolean not null default false,
  value        numeric(8, 2) not null check (value >= 0 and value < 100000),   -- kg, reps or seconds
  reps         int check (reps between 0 and 1000),
  sets         int check (sets between 0 and 100),
  is_pb        boolean not null default false,
  logged_at    timestamptz not null default now(),
  unique (member_id, exercise_id)
);
create index exercise_logs_member_key on public.exercise_logs (member_id, exercise_key, logged_at);

create function public._exercise_key(p_name text) returns text
language sql immutable as $$ select lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g')) $$;

-- can this member see / record the workout for this class? (booked or attended, feature switched on)
create function public._can_log(p_member uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin()
      or ((select progress_enabled from settings)
          and exists (select 1 from bookings b where b.session_id = p_session and b.member_id = p_member
                       and b.status in ('booked', 'attended')));
$$;

alter table public.class_workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.exercise_logs enable row level security;
create policy class_workouts_read on public.class_workouts for select to authenticated
  using (public._can_log(auth.uid(), session_id));
create policy workout_exercises_read on public.workout_exercises for select to authenticated
  using (public._can_log(auth.uid(), session_id));
-- her own numbers; Fatima only if the member shares them
create policy exercise_logs_read on public.exercise_logs for select to authenticated
  using (member_id = auth.uid()
         or (public.is_admin() and (select share_progress from public.profiles p where p.id = member_id)));
revoke all on public.class_workouts, public.workout_exercises, public.exercise_logs from anon;
revoke insert, update, delete on public.class_workouts, public.workout_exercises, public.exercise_logs from authenticated;

-- ---------------------------------------------------------------------------------------------
-- Fatima: save a class's workout. p_exercises: [{id?, name, target, measure, lower_is_better}]
-- in order. Exercises left out are removed, unless someone has already recorded them.
-- ---------------------------------------------------------------------------------------------
create function public.admin_save_workout(p_session uuid, p_notes text, p_exercises jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb; i int := 0; v_ids uuid[] := '{}'; v_id uuid;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if not exists (select 1 from sessions where id = p_session) then raise exception 'class_not_found'; end if;
  if jsonb_array_length(coalesce(p_exercises, '[]')) > 30 then raise exception 'too_many'; end if;

  insert into class_workouts (session_id, notes) values (p_session, coalesce(p_notes, ''))
  on conflict (session_id) do update set notes = excluded.notes, updated_at = now();

  for e in select * from jsonb_array_elements(coalesce(p_exercises, '[]')) loop
    v_id := nullif(e->>'id', '')::uuid;
    if v_id is not null and exists (select 1 from workout_exercises where id = v_id and session_id = p_session) then
      update workout_exercises
         set position = i, name = btrim(e->>'name'), target = coalesce(btrim(e->>'target'), ''),
             measure = coalesce(e->>'measure', 'weight'), lower_is_better = coalesce((e->>'lower_is_better')::boolean, false)
       where id = v_id;
    else
      insert into workout_exercises (session_id, position, name, target, measure, lower_is_better)
      values (p_session, i, btrim(e->>'name'), coalesce(btrim(e->>'target'), ''), coalesce(e->>'measure', 'weight'),
              coalesce((e->>'lower_is_better')::boolean, false))
      returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
    i := i + 1;
  end loop;

  if exists (select 1 from workout_exercises w where w.session_id = p_session and w.id <> all (v_ids)
              and exists (select 1 from exercise_logs l where l.exercise_id = w.id)) then
    raise exception 'exercise_has_logs';
  end if;
  delete from workout_exercises w where w.session_id = p_session and w.id <> all (v_ids);
end $$;
revoke all on function public.admin_save_workout(uuid, text, jsonb) from public, anon;
grant execute on function public.admin_save_workout(uuid, text, jsonb) to authenticated;

-- Fatima: the most recent earlier class of the same type that has a workout (to copy from)
create function public.admin_last_workout(p_session uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select w.session_id into v
    from class_workouts w join sessions s on s.id = w.session_id
    join sessions me on me.id = p_session
   where s.class_type_id = me.class_type_id and s.id <> me.id and s.starts_at < me.starts_at
     and exists (select 1 from workout_exercises x where x.session_id = w.session_id)
   order by s.starts_at desc limit 1;
  return v;
end $$;
revoke all on function public.admin_last_workout(uuid) from public, anon;
grant execute on function public.admin_last_workout(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- A member records her numbers for a class. p_entries: [{exercise_id, value, reps?, sets?}];
-- a null value clears that exercise. Returns each exercise with her previous best and whether
-- this is a new PB (a first-ever entry is a starting point, not a PB).
-- ---------------------------------------------------------------------------------------------
create function public.log_workout(p_session uuid, p_entries jsonb)
returns table (exercise_id uuid, exercise_name text, measure text, value numeric, previous_best numeric, is_pb boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare e jsonb; x workout_exercises; v_key text; v_prev numeric; v_val numeric; v_pb boolean; v_pbs text[] := '{}';
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not _can_log(auth.uid(), p_session) then raise exception 'not_allowed'; end if;
  perform 1 from profiles where id = auth.uid() for update;   -- one save at a time per member

  for e in select * from jsonb_array_elements(coalesce(p_entries, '[]')) loop
    select * into x from workout_exercises w where w.id = (e->>'exercise_id')::uuid and w.session_id = p_session;
    if not found then raise exception 'exercise_not_found'; end if;
    v_val := nullif(e->>'value', '')::numeric;
    if v_val is null then
      delete from exercise_logs l where l.member_id = auth.uid() and l.exercise_id = x.id;
      continue;
    end if;
    v_key := _exercise_key(x.name);
    select case when x.lower_is_better then min(l.value) else max(l.value) end into v_prev
      from exercise_logs l
     where l.member_id = auth.uid() and l.exercise_key = v_key and l.measure = x.measure and l.exercise_id is distinct from x.id;
    v_pb := v_prev is not null and (case when x.lower_is_better then v_val < v_prev else v_val > v_prev end);

    insert into exercise_logs (member_id, exercise_id, session_id, exercise_key, exercise_name, measure, lower_is_better, value, reps, sets, is_pb)
    values (auth.uid(), x.id, p_session, v_key, x.name, x.measure, x.lower_is_better, v_val,
            nullif(e->>'reps', '')::int, nullif(e->>'sets', '')::int, v_pb)
    on conflict (member_id, exercise_id) do update
      set value = excluded.value, reps = excluded.reps, sets = excluded.sets, is_pb = excluded.is_pb,
          exercise_name = excluded.exercise_name, exercise_key = excluded.exercise_key, logged_at = now();

    if v_pb then v_pbs := v_pbs || x.name; end if;
    exercise_id := x.id; exercise_name := x.name; measure := x.measure; value := v_val; previous_best := v_prev; is_pb := v_pb;
    return next;
  end loop;

  -- a note in Messages for the record (no push or email: she's just seen it on screen)
  if array_length(v_pbs, 1) > 0 then
    insert into notifications (member_id, session_id, kind, title, body, send_email, sent_at)
    values (auth.uid(), p_session, 'pb',
            case when array_length(v_pbs, 1) = 1 then 'New personal best!' else array_length(v_pbs, 1) || ' new personal bests!' end,
            'You beat your best in ' || array_to_string(v_pbs, ', ') || '. You''re getting stronger, one session at a time.',
            false, now());
  end if;
end $$;
revoke all on function public.log_workout(uuid, jsonb) from public, anon;
grant execute on function public.log_workout(uuid, jsonb) to authenticated;

-- her best and latest for every exercise she has recorded
create function public.my_progress()
returns table (exercise_key text, exercise_name text, measure text, lower_is_better boolean,
               best numeric, best_at timestamptz, latest numeric, latest_at timestamptz, times int)
language sql stable security definer set search_path = public as $$
  with mine as (select * from exercise_logs where member_id = auth.uid()),
  ranked as (
    select m.*,
           row_number() over (partition by exercise_key, measure order by case when lower_is_better then value end asc,
                                                                          case when not lower_is_better then value end desc, logged_at) as best_rank,
           row_number() over (partition by exercise_key, measure order by logged_at desc) as latest_rank,
           count(*) over (partition by exercise_key, measure) as n
      from mine m)
  select b.exercise_key, l.exercise_name, b.measure, b.lower_is_better, b.value, b.logged_at, l.value, l.logged_at, b.n::int
    from ranked b join ranked l on l.exercise_key = b.exercise_key and l.measure = b.measure and l.latest_rank = 1
   where b.best_rank = 1
   order by l.logged_at desc;
$$;
revoke all on function public.my_progress() from public, anon;
grant execute on function public.my_progress() to authenticated;

-- share (or stop sharing) her numbers with the coach
create function public.set_share_progress(p_share boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update profiles set share_progress = coalesce(p_share, false) where id = auth.uid();
end $$;
revoke all on function public.set_share_progress(boolean) from public, anon;
grant execute on function public.set_share_progress(boolean) to authenticated;

-- the workout for one class, with her numbers (if any) and her best before this class
create function public.my_workout(p_session uuid)
returns table (exercise_id uuid, name text, target text, measure text, lower_is_better boolean,
               value numeric, reps int, sets int, previous_best numeric, notes text)
language sql stable security definer set search_path = public as $$
  select w.id, w.name, w.target, w.measure, w.lower_is_better, l.value, l.reps, l.sets,
         (select case when w.lower_is_better then min(o.value) else max(o.value) end
            from exercise_logs o
           where o.member_id = auth.uid() and o.exercise_key = _exercise_key(w.name) and o.measure = w.measure
             and o.exercise_id is distinct from w.id),
         cw.notes
    from workout_exercises w
    join class_workouts cw on cw.session_id = w.session_id
    left join exercise_logs l on l.exercise_id = w.id and l.member_id = auth.uid()
   where w.session_id = p_session and _can_log(auth.uid(), p_session)
   order by w.position;
$$;
revoke all on function public.my_workout(uuid) from public, anon;
grant execute on function public.my_workout(uuid) to authenticated;

-- her most recent class (last 3 days) that has a workout she hasn't recorded yet: for the Home prompt
create function public.my_workout_to_log()
returns table (session_id uuid, class_name text, starts_at timestamptz, exercises int)
language sql stable security definer set search_path = public as $$
  select s.id, ct.name, s.starts_at, (select count(*)::int from workout_exercises w where w.session_id = s.id)
    from bookings b
    join sessions s on s.id = b.session_id
    join class_types ct on ct.id = s.class_type_id
   where b.member_id = auth.uid() and b.status in ('booked', 'attended') and not s.cancelled
     and (select progress_enabled from settings)
     and s.starts_at < now() and s.starts_at > now() - interval '3 days'
     and exists (select 1 from workout_exercises w where w.session_id = s.id)
     and not exists (select 1 from exercise_logs l where l.session_id = s.id and l.member_id = auth.uid())
   order by s.starts_at desc
   limit 1;
$$;
revoke all on function public.my_workout_to_log() from public, anon;
grant execute on function public.my_workout_to_log() to authenticated;

-- her recorded numbers over time (or a member's who shares them, for Fatima): for history and graphs
create function public.progress_history(p_member uuid default null)
returns table (session_id uuid, class_name text, starts_at timestamptz, exercise_key text, exercise_name text,
               measure text, lower_is_better boolean, value numeric, reps int, sets int, is_pb boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_member uuid := coalesce(p_member, auth.uid());
begin
  if v_member <> auth.uid() and not (is_admin() and (select share_progress from profiles where id = v_member)) then
    raise exception 'not_allowed';
  end if;
  return query
    select l.session_id, ct.name, s.starts_at, l.exercise_key, l.exercise_name, l.measure, l.lower_is_better,
           l.value, l.reps, l.sets, l.is_pb
      from exercise_logs l
      join sessions s on s.id = l.session_id
      join class_types ct on ct.id = s.class_type_id
     where l.member_id = v_member
     order by s.starts_at, l.logged_at;
end $$;
revoke all on function public.progress_history(uuid) from public, anon;
grant execute on function public.progress_history(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Stage 2: scan the whiteboard. A photo is read by AI into the exercise list, which is checked
-- and saved like a typed one. Fatima can always add or change a class's workout. A member who was
-- in the class can add it if Fatima hasn't yet, so everyone who came gets it without each taking
-- a photo; after that, only Fatima can change it.
-- ---------------------------------------------------------------------------------------------
alter table public.class_workouts add column created_by uuid references public.profiles(id) on delete set null;

create table public.workout_scans (
  id         bigint generated always as identity primary key,
  member_id  uuid not null references public.profiles(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  created_at timestamptz not null default now()
);
create index workout_scans_member on public.workout_scans (member_id, created_at);
alter table public.workout_scans enable row level security;   -- no policies: only these functions touch it
revoke all on public.workout_scans from anon, authenticated;

-- may this person add (or change) the workout for this class?
create function public._can_edit_workout(p_member uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin()
      or (_can_log(p_member, p_session)
          and not exists (select 1 from workout_exercises w where w.session_id = p_session));
$$;

-- before a photo is read: checks who's asking and keeps the AI cost in check
-- (members 5 photos a day, Fatima 40)
create function public.start_workout_scan(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_used int;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not _can_edit_workout(auth.uid(), p_session) then raise exception 'not_allowed'; end if;
  select count(*) into v_used from workout_scans where member_id = auth.uid() and created_at > now() - interval '1 day';
  if v_used >= (case when is_admin() then 40 else 5 end) then raise exception 'too_many_scans'; end if;
  insert into workout_scans (member_id, session_id) values (auth.uid(), p_session);
end $$;
revoke all on function public.start_workout_scan(uuid) from public, anon;
grant execute on function public.start_workout_scan(uuid) to authenticated;

-- saving a workout: Fatima any time; a member only for a class she was in that has none yet
create or replace function public.admin_save_workout(p_session uuid, p_notes text, p_exercises jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb; i int := 0; v_ids uuid[] := '{}'; v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not _can_edit_workout(auth.uid(), p_session) then raise exception 'not_allowed'; end if;
  if not exists (select 1 from sessions where id = p_session) then raise exception 'class_not_found'; end if;
  if jsonb_array_length(coalesce(p_exercises, '[]')) > 30 then raise exception 'too_many'; end if;
  if not is_admin() and jsonb_array_length(coalesce(p_exercises, '[]')) = 0 then raise exception 'not_allowed'; end if;

  insert into class_workouts (session_id, notes, created_by) values (p_session, coalesce(p_notes, ''), auth.uid())
  on conflict (session_id) do update set notes = excluded.notes, updated_at = now();

  for e in select * from jsonb_array_elements(coalesce(p_exercises, '[]')) loop
    v_id := nullif(e->>'id', '')::uuid;
    if v_id is not null and exists (select 1 from workout_exercises where id = v_id and session_id = p_session) then
      update workout_exercises
         set position = i, name = btrim(e->>'name'), target = coalesce(btrim(e->>'target'), ''),
             measure = coalesce(e->>'measure', 'weight'), lower_is_better = coalesce((e->>'lower_is_better')::boolean, false)
       where id = v_id;
    else
      insert into workout_exercises (session_id, position, name, target, measure, lower_is_better)
      values (p_session, i, btrim(e->>'name'), coalesce(btrim(e->>'target'), ''), coalesce(e->>'measure', 'weight'),
              coalesce((e->>'lower_is_better')::boolean, false))
      returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
    i := i + 1;
  end loop;

  if exists (select 1 from workout_exercises w where w.session_id = p_session and w.id <> all (v_ids)
              and exists (select 1 from exercise_logs l where l.exercise_id = w.id)) then
    raise exception 'exercise_has_logs';
  end if;
  delete from workout_exercises w where w.session_id = p_session and w.id <> all (v_ids);
end $$;

-- workout milestones: a message the first time she logs her 1st, 10th, 25th, 50th, 100th workout
create function public._workout_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int; v_title text;
begin
  -- only the first number she records for a class counts that class
  if exists (select 1 from exercise_logs l where l.member_id = new.member_id and l.session_id = new.session_id and l.id <> new.id) then
    return null;
  end if;
  select count(distinct session_id) into v_n from exercise_logs where member_id = new.member_id;
  v_title := case when v_n = 1 then 'Your first workout logged!' else v_n || ' workouts logged!' end;
  if v_n in (1, 10, 25, 50, 100) and not exists (
       select 1 from notifications where member_id = new.member_id and kind = 'workout_milestone' and title = v_title) then
    -- shown in Messages; no push or email, she's in the app logging it
    insert into notifications (member_id, kind, title, body, send_email, sent_at)
    values (new.member_id, 'workout_milestone', v_title,
            case when v_n = 1 then 'That''s your starting point. Log each class and watch your personal bests add up in Empower Me.'
                 else 'That''s ' || v_n || ' workouts tracked in Empower Me. Look how far you''ve come!' end,
            false, now());
  end if;
  return null;
end $$;
create trigger exercise_logs_milestone after insert on public.exercise_logs
  for each row execute function public._workout_milestone();
