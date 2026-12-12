-- Empower Her Club: booking rules.
-- Members never write to bookings or credits directly: every change goes through
-- these functions, which lock the class row so two people can't take the last spot.

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin')
$$;

-- one place that changes a balance and writes the ledger
create function public._change_credits(p_member uuid, p_delta int, p_reason text, p_booking uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_balance int;
begin
  update profiles set credits = credits + p_delta
   where id = p_member
   returning credits into v_balance;
  if v_balance is null then raise exception 'member_not_found'; end if;
  if v_balance < 0 then raise exception 'not_enough_credits'; end if;
  if p_delta <> 0 then
    insert into credit_ledger (member_id, delta, balance, reason, booking_id)
    values (p_member, p_delta, v_balance, p_reason, p_booking);
  end if;
  return v_balance;
end $$;

create function public._notify(p_member uuid, p_title text, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (member_id, title, body) values (p_member, p_title, p_body)
$$;

create function public._seats_taken(p_session uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from bookings where session_id = p_session and status in ('booked','attended')
$$;

-- fill free spots from the waiting list, earliest first.
-- someone without enough credits when their turn comes is skipped and told why.
create function public._promote_waitlist(p_session uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  s        record;
  w        record;
  v_cost   int;
  promoted int := 0;
begin
  select se.*, ct.credits_cost, ct.name as class_name
    into s
    from sessions se join class_types ct on ct.id = se.class_type_id
   where se.id = p_session;
  if s.cancelled or s.starts_at <= now() then return 0; end if;
  v_cost := s.credits_cost;

  while _seats_taken(p_session) < s.capacity loop
    select b.*, p.credits into w
      from bookings b join profiles p on p.id = b.member_id
     where b.session_id = p_session and b.status = 'waitlist'
     order by b.created_at
     limit 1
     for update of b;
    exit when not found;

    if w.credits >= v_cost then
      update bookings set status = 'booked', credits_spent = v_cost, updated_at = now() where id = w.id;
      perform _change_credits(w.member_id, -v_cost, 'booking', w.id);
      perform _notify(w.member_id, 'You''re in!',
        'A spot opened in ' || s.class_name || ' on ' ||
        to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') || '. You''re booked in.');
      promoted := promoted + 1;
    else
      update bookings set status = 'cancelled', updated_at = now() where id = w.id;
      perform _notify(w.member_id, 'A spot opened up',
        'A spot opened in ' || s.class_name || ' but you had no credits left, so it went to the next person.');
    end if;
  end loop;
  return promoted;
end $$;

-- ---------- member actions ----------

-- book a class; if it's full, join the waiting list instead
create function public.book_class(p_session uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  s       record;
  v_cred  int;
  b       bookings;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;

  select se.*, ct.credits_cost into s
    from sessions se join class_types ct on ct.id = se.class_type_id
   where se.id = p_session
     for update of se;
  if not found then raise exception 'class_not_found'; end if;
  if s.cancelled then raise exception 'class_cancelled'; end if;
  if s.starts_at <= now() then raise exception 'class_started'; end if;

  if exists (select 1 from bookings where session_id = p_session and member_id = v_uid
             and status in ('booked','waitlist')) then
    raise exception 'already_booked';
  end if;

  select credits into v_cred from profiles where id = v_uid for update;
  if v_cred is null then raise exception 'member_not_found'; end if;
  if v_cred < s.credits_cost then raise exception 'not_enough_credits'; end if;

  if _seats_taken(p_session) < s.capacity then
    insert into bookings (session_id, member_id, status, credits_spent)
    values (p_session, v_uid, 'booked', s.credits_cost)
    returning * into b;
    perform _change_credits(v_uid, -s.credits_cost, 'booking', b.id);
  else
    -- no credit is taken until a spot is actually given
    insert into bookings (session_id, member_id, status)
    values (p_session, v_uid, 'waitlist')
    returning * into b;
  end if;
  return b;
end $$;

-- cancel a booking or leave the waiting list.
-- cancelling earlier than the window (24 hours by default) gives the credit back.
create function public.cancel_booking(p_booking uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  b        bookings;
  s        sessions;
  v_window int;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;

  select * into b from bookings where id = p_booking;
  if not found then raise exception 'booking_not_found'; end if;
  if b.member_id <> v_uid and not is_admin() then raise exception 'not_allowed'; end if;

  select * into s from sessions where id = b.session_id for update;
  select * into b from bookings where id = p_booking for update;   -- re-read under the class lock

  if b.status = 'waitlist' then
    update bookings set status = 'cancelled', updated_at = now() where id = b.id returning * into b;
    return b;
  end if;
  if b.status <> 'booked' then raise exception 'not_cancellable'; end if;
  if s.starts_at <= now() then raise exception 'class_started'; end if;

  select cancel_window_hours into v_window from settings;
  update bookings set status = 'cancelled', updated_at = now(),
         credit_refunded = (now() <= s.starts_at - make_interval(hours => v_window))
   where id = b.id returning * into b;

  if b.credit_refunded and b.credits_spent > 0 then
    perform _change_credits(b.member_id, b.credits_spent, 'refund', b.id);
  end if;

  perform _promote_waitlist(s.id);
  return b;
end $$;

-- check in from shortly before class until it ends
create function public.check_in(p_booking uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings; s record; v_open int;
begin
  select * into b from bookings where id = p_booking for update;
  if not found or (b.member_id <> auth.uid() and not is_admin()) then raise exception 'booking_not_found'; end if;
  if b.status <> 'booked' then raise exception 'not_booked'; end if;
  select se.starts_at, ct.duration_min into s
    from sessions se join class_types ct on ct.id = se.class_type_id where se.id = b.session_id;
  select checkin_opens_minutes into v_open from settings;
  if now() < s.starts_at - make_interval(mins => v_open) then raise exception 'checkin_not_open'; end if;
  if now() > s.starts_at + make_interval(mins => s.duration_min) then raise exception 'class_finished'; end if;
  update bookings set checked_in_at = coalesce(checked_in_at, now()), updated_at = now()
   where id = b.id returning * into b;
  return b;
end $$;

-- ---------- reading ----------

-- the timetable with live spot counts and the signed-in member's own status
create function public.list_classes(p_from timestamptz, p_to timestamptz)
returns table (
  session_id uuid, starts_at timestamptz, capacity int, location text, cancelled boolean,
  class_type_id uuid, class_name text, description text, colour text, duration_min int, credits_cost int,
  trainer_name text, seats_taken int, waitlist_count int,
  my_booking_id uuid, my_status text, my_waitlist_position int, my_checked_in boolean
)
language sql stable security definer set search_path = public as $$
  select se.id, se.starts_at, se.capacity, se.location, se.cancelled,
         ct.id, ct.name, ct.description, ct.colour, ct.duration_min, ct.credits_cost,
         t.name,
         (select count(*)::int from bookings x where x.session_id = se.id and x.status in ('booked','attended')),
         (select count(*)::int from bookings x where x.session_id = se.id and x.status = 'waitlist'),
         mb.id, mb.status,
         case when mb.status = 'waitlist' then
           (select count(*)::int from bookings x where x.session_id = se.id and x.status = 'waitlist'
              and x.created_at <= mb.created_at)
         end,
         mb.checked_in_at is not null
    from sessions se
    join class_types ct on ct.id = se.class_type_id
    left join trainers t on t.id = se.trainer_id
    left join lateral (
      select b.id, b.status, b.created_at, b.checked_in_at from bookings b
       where b.session_id = se.id and b.member_id = auth.uid()
       order by (b.status in ('booked','waitlist','attended')) desc, b.created_at desc
       limit 1
    ) mb on true
   where se.starts_at >= p_from and se.starts_at < p_to
     and auth.uid() is not null
   order by se.starts_at
$$;

-- ---------- billing ----------

-- start a new billing period for a member: called when Stripe or GoCardless confirms a payment.
create function public.grant_period_credits(p_member uuid, p_tier uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_amount int; v_old int; v_roll boolean;
begin
  select monthly_credits into v_amount from tiers where id = p_tier;
  if v_amount is null then raise exception 'tier_not_found'; end if;
  select credits_roll_over into v_roll from settings;
  select credits into v_old from profiles where id = p_member for update;
  if v_old is null then raise exception 'member_not_found'; end if;

  update profiles set tier_id = p_tier, membership_status = 'active' where id = p_member;
  if not v_roll and v_old > 0 then
    perform _change_credits(p_member, -v_old, 'expired');
  end if;
  return _change_credits(p_member, v_amount, 'monthly_allocation');
end $$;

-- after classes end: bookings become attended
create function public.close_finished_classes() returns int
language sql security definer set search_path = public as $$
  with done as (
    update bookings b set status = 'attended', updated_at = now()
      from sessions se join class_types ct on ct.id = se.class_type_id
     where b.session_id = se.id and b.status = 'booked'
       and se.starts_at + make_interval(mins => ct.duration_min) < now()
    returning 1)
  select count(*)::int from done;
$$;

-- ---------- admin actions ----------

create function public.admin_adjust_credits(p_member uuid, p_delta int, p_note text default '')
returns int language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  return _change_credits(p_member, p_delta,
    'admin_adjustment' || case when p_note <> '' then ': ' || p_note else '' end);
end $$;

create function public.admin_update_member(p_member uuid, p_role text, p_tier uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if p_member = auth.uid() and p_role <> 'admin' then raise exception 'cannot_remove_own_admin'; end if;
  update profiles set role = p_role, tier_id = p_tier, membership_status = p_status where id = p_member;
end $$;

-- cancel a whole class: everyone booked gets their credit back and a message
create function public.admin_cancel_class(p_session uuid, p_message text default '')
returns int language plpgsql security definer set search_path = public as $$
declare s record; b record; n int := 0;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select se.*, ct.name as class_name into s
    from sessions se join class_types ct on ct.id = se.class_type_id where se.id = p_session for update of se;
  if not found then raise exception 'class_not_found'; end if;
  update sessions set cancelled = true where id = p_session;
  for b in select * from bookings where session_id = p_session and status in ('booked','waitlist') for update loop
    update bookings set status = 'cancelled', updated_at = now(),
           credit_refunded = (b.status = 'booked' and b.credits_spent > 0) where id = b.id;
    if b.status = 'booked' and b.credits_spent > 0 then
      perform _change_credits(b.member_id, b.credits_spent, 'refund', b.id);
    end if;
    perform _notify(b.member_id, 'Class cancelled',
      s.class_name || ' on ' || to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') ||
      ' has been cancelled' || case when b.status = 'booked' then '. Your credit is back in your account.' else '.' end ||
      case when p_message <> '' then ' ' || p_message else '' end);
    n := n + 1;
  end loop;
  return n;
end $$;

-- send a message to every member (or one member)
create function public.admin_announce(p_title text, p_body text, p_member uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  insert into notifications (member_id, title, body) values (p_member, p_title, p_body);
end $$;

-- capacity raised by admin: fill the new spots from the waiting list
create function public._after_capacity_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.capacity > old.capacity then perform _promote_waitlist(new.id); end if;
  return new;
end $$;
create trigger sessions_capacity_up after update of capacity on public.sessions
  for each row execute function public._after_capacity_change();
