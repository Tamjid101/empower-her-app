-- Empower Me early access, and records she adds herself.
-- Fatima can switch Empower Me on for one member (e.g. her test account) before switching it on
-- for everyone. Those members can also add their own records without a class (e.g. "Deadlift
-- 50 kg today"); they count towards personal bests and graphs like class records.

alter table public.profiles add column progress_early_access boolean not null default false;

-- is Empower Me on for this member?
create function public._progress_on(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (select progress_enabled from settings)
      or coalesce((select progress_early_access from profiles where id = p_member), false)
      or exists (select 1 from profiles where id = p_member and role = 'admin');
$$;

create or replace function public._can_log(p_member uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin()
      or (_progress_on(p_member)
          and exists (select 1 from bookings b where b.session_id = p_session and b.member_id = p_member
                       and b.status in ('booked', 'attended')));
$$;

create or replace function public.my_workout_to_log()
returns table (session_id uuid, class_name text, starts_at timestamptz, exercises int)
language sql stable security definer set search_path = public as $$
  select s.id, ct.name, s.starts_at, (select count(*)::int from workout_exercises w where w.session_id = s.id)
    from bookings b
    join sessions s on s.id = b.session_id
    join class_types ct on ct.id = s.class_type_id
   where b.member_id = auth.uid() and b.status in ('booked', 'attended') and not s.cancelled
     and _progress_on(auth.uid())
     and s.starts_at < now() and s.starts_at > now() - interval '3 days'
     and exists (select 1 from workout_exercises w where w.session_id = s.id)
     and not exists (select 1 from exercise_logs l where l.session_id = s.id and l.member_id = auth.uid())
   order by s.starts_at desc
   limit 1;
$$;

-- own records have no class or class exercise
alter table public.exercise_logs alter column exercise_id drop not null, alter column session_id drop not null;
alter table public.exercise_logs add constraint exercise_logs_class_or_own check ((exercise_id is null) = (session_id is null));

create function public.add_own_record(p_name text, p_measure text, p_lower_is_better boolean, p_value numeric,
                                      p_reps int default null, p_sets int default null, p_on date default null)
returns table (exercise_name text, measure text, value numeric, previous_best numeric, is_pb boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_key text; v_prev numeric; v_pb boolean; v_name text := btrim(coalesce(p_name, '')); v_lower boolean;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not _progress_on(auth.uid()) then raise exception 'not_allowed'; end if;
  if length(v_name) not between 1 and 80 or p_measure not in ('weight', 'reps', 'time') or p_value is null or p_value < 0 or p_value >= 100000 then
    raise exception 'check_record';
  end if;
  if p_on is not null and (p_on > (now() at time zone 'Europe/London')::date or p_on < (now() at time zone 'Europe/London')::date - 3650) then
    raise exception 'check_record';
  end if;
  perform 1 from profiles where id = auth.uid() for update;
  v_lower := p_measure = 'time' and coalesce(p_lower_is_better, false);
  v_key := _exercise_key(v_name);
  select case when v_lower then min(l.value) else max(l.value) end into v_prev
    from exercise_logs l where l.member_id = auth.uid() and l.exercise_key = v_key and l.measure = p_measure;
  v_pb := v_prev is not null and (case when v_lower then p_value < v_prev else p_value > v_prev end);
  insert into exercise_logs (member_id, exercise_key, exercise_name, measure, lower_is_better, value, reps, sets, is_pb, logged_at)
  values (auth.uid(), v_key, v_name, p_measure, v_lower, p_value, p_reps, p_sets, v_pb,
          case when p_on is null or p_on = (now() at time zone 'Europe/London')::date then now()
               else (p_on + time '12:00') at time zone 'Europe/London' end);
  if v_pb then
    insert into notifications (member_id, kind, title, body, send_email, sent_at)
    values (auth.uid(), 'pb', 'New personal best!', 'You beat your best in ' || v_name || '. You''re getting stronger, one session at a time.', false, now());
  end if;
  exercise_name := v_name; measure := p_measure; value := p_value; previous_best := v_prev; is_pb := v_pb;
  return next;
end $$;
revoke all on function public.add_own_record(text, text, boolean, numeric, int, int, date) from public, anon;
grant execute on function public.add_own_record(text, text, boolean, numeric, int, int, date) to authenticated;

-- remove one of her own records (a typo, say)
create function public.delete_own_record(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from exercise_logs where id = p_id and member_id = auth.uid() and session_id is null;
  if not found then raise exception 'not_allowed'; end if;
end $$;
revoke all on function public.delete_own_record(uuid) from public, anon;
grant execute on function public.delete_own_record(uuid) to authenticated;

-- history now includes own records (no class: shown as "Own record", dated when she did it)
drop function public.progress_history(uuid);
create function public.progress_history(p_member uuid default null)
returns table (id uuid, session_id uuid, class_name text, starts_at timestamptz, exercise_key text, exercise_name text,
               measure text, lower_is_better boolean, value numeric, reps int, sets int, is_pb boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_member uuid := coalesce(p_member, auth.uid());
begin
  if v_member <> auth.uid() and not (is_admin() and (select pr.share_progress from profiles pr where pr.id = v_member)) then
    raise exception 'not_allowed';
  end if;
  return query
    select l.id, l.session_id, coalesce(ct.name, 'Own record'), coalesce(s.starts_at, l.logged_at), l.exercise_key, l.exercise_name,
           l.measure, l.lower_is_better, l.value, l.reps, l.sets, l.is_pb
      from exercise_logs l
      left join sessions s on s.id = l.session_id
      left join class_types ct on ct.id = s.class_type_id
     where l.member_id = v_member
     order by coalesce(s.starts_at, l.logged_at), l.logged_at;
end $$;
revoke all on function public.progress_history(uuid) from public, anon;
grant execute on function public.progress_history(uuid) to authenticated;

-- milestones count classes she logged, not own records
create or replace function public._workout_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int; v_title text;
begin
  if new.session_id is null then return null; end if;
  if exists (select 1 from exercise_logs l where l.member_id = new.member_id and l.session_id = new.session_id and l.id <> new.id) then
    return null;
  end if;
  select count(distinct session_id) into v_n from exercise_logs where member_id = new.member_id;
  v_title := case when v_n = 1 then 'Your first workout logged!' else v_n || ' workouts logged!' end;
  if v_n in (1, 10, 25, 50, 100) and not exists (
       select 1 from notifications where member_id = new.member_id and kind = 'workout_milestone' and title = v_title) then
    insert into notifications (member_id, kind, title, body, send_email, sent_at)
    values (new.member_id, 'workout_milestone', v_title,
            case when v_n = 1 then 'That''s your starting point. Log each class and watch your personal bests add up in Empower Me.'
                 else 'That''s ' || v_n || ' workouts tracked in Empower Me. Look how far you''ve come!' end,
            false, now());
  end if;
  return null;
end $$;

-- Fatima: give one member early access (from their page in the dashboard)
create function public.admin_set_progress_access(p_member uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  update profiles set progress_early_access = coalesce(p_on, false) where id = p_member;
end $$;
revoke all on function public.admin_set_progress_access(uuid, boolean) from public, anon;
grant execute on function public.admin_set_progress_access(uuid, boolean) to authenticated;
