-- "Plan a month": Fatima lays out a month's classes on one screen and publishes them in one go.
-- p_classes is the whole month as she wants it: [{"at": "<timestamptz>", "class_type_id": "<uuid>"}].
-- Classes already there and still wanted are left alone (bookings untouched). New ones are added.
-- Ones she's taken off are removed; if anyone is booked into one, it's cancelled the normal way
-- instead (everyone gets their credit back and a message). Classes that have already started
-- are never changed.
create function public.admin_publish_month(p_from timestamptz, p_to timestamptz, p_classes jsonb, p_message text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s record; v_added int := 0; v_removed int := 0; v_cancelled int := 0;
  v_trainer uuid; v_venue text;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if p_to <= p_from or p_to - p_from > interval '45 days' then raise exception 'bad_range'; end if;

  drop table if exists _want;
  create temp table _want on commit drop as
    select (c->>'at')::timestamptz as at, (c->>'class_type_id')::uuid as class_type_id
      from jsonb_array_elements(coalesce(p_classes, '[]'::jsonb)) c;
  if exists (select 1 from _want w where w.at < p_from or w.at >= p_to) then raise exception 'outside_month'; end if;
  if exists (select 1 from _want w left join class_types ct on ct.id = w.class_type_id where ct.id is null) then
    raise exception 'class_type_not_found';
  end if;

  -- take off the ones she removed
  for s in select se.id,
                  exists (select 1 from bookings b where b.session_id = se.id and b.status in ('booked', 'waitlist')) as booked
             from sessions se
            where se.starts_at >= p_from and se.starts_at < p_to and se.starts_at > now() and not se.cancelled
              and not exists (select 1 from _want w where w.at = se.starts_at and w.class_type_id = se.class_type_id) loop
    if s.booked then
      perform admin_cancel_class(s.id, coalesce(nullif(p_message, ''), 'This class has been taken off the timetable.'));
      v_cancelled := v_cancelled + 1;
    else
      delete from sessions where id = s.id;
      v_removed := v_removed + 1;
    end if;
  end loop;

  -- add the new ones (coach and studio: the usual ones)
  select id into v_trainer from trainers where active order by name limit 1;
  select name into v_venue from venues where active order by name limit 1;
  insert into sessions (class_type_id, trainer_id, starts_at, capacity, location)
  select w.class_type_id, v_trainer, w.at, ct.capacity, coalesce(v_venue, 'Woodford studio')
    from _want w join class_types ct on ct.id = w.class_type_id
   where w.at > now()
     and not exists (select 1 from sessions se where se.starts_at = w.at and se.class_type_id = w.class_type_id and not se.cancelled);
  get diagnostics v_added = row_count;

  return jsonb_build_object('added', v_added, 'removed', v_removed, 'cancelled', v_cancelled);
end $$;
revoke all on function public.admin_publish_month(timestamptz, timestamptz, jsonb, text) from public, anon;
grant execute on function public.admin_publish_month(timestamptz, timestamptz, jsonb, text) to authenticated;
