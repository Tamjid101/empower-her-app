-- Empower Her Club: no-shows, private member notes, email + push messages,
-- rescheduling, class reminders and reports for the dashboard.

-- ---------- settings ----------
alter table public.settings
  add column reminder_minutes      int  not null default 60,   -- reminder this long before class
  add column noshow_credit_penalty int  not null default 1;    -- credits taken off next month per no-show

-- ---------- no-shows ----------
-- a no-show (booked, didn't come, didn't cancel) costs a credit from next month's allocation
alter table public.profiles add column pending_penalty int not null default 0 check (pending_penalty >= 0);

-- Fatima marks a no-show (or undoes one) from the class list in the dashboard
create function public.admin_set_attendance(p_booking uuid, p_attended boolean)
returns public.bookings language plpgsql security definer set search_path = public as $$
declare b bookings; v_pen int; s record;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found then raise exception 'booking_not_found'; end if;
  if b.status not in ('booked','attended','no_show') then raise exception 'not_booked'; end if;
  select noshow_credit_penalty into v_pen from settings;
  select se.starts_at, ct.name into s from sessions se join class_types ct on ct.id = se.class_type_id
   where se.id = b.session_id;

  if not p_attended and b.status <> 'no_show' then
    update bookings set status = 'no_show', updated_at = now() where id = b.id returning * into b;
    update profiles set pending_penalty = pending_penalty + v_pen where id = b.member_id;
    perform _notify(b.member_id, 'Missed class',
      'You were marked as not attending ' || s.name || ' on ' ||
      to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon') ||
      '. As per the studio policy, ' || v_pen || ' credit will come off next month. Please cancel in the app if you can''t make it.');
  elsif p_attended and b.status = 'no_show' then
    update bookings set status = case when s.starts_at < now() then 'attended' else 'booked' end, updated_at = now()
     where id = b.id returning * into b;
    update profiles set pending_penalty = greatest(0, pending_penalty - v_pen) where id = b.member_id;
  end if;
  return b;
end $$;

-- new billing period: allocation minus any no-show penalties, then penalties are cleared
create or replace function public.grant_period_credits(p_member uuid, p_tier uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_amount int; v_old int; v_pen int; v_roll boolean; v_bal int;
begin
  select monthly_credits into v_amount from tiers where id = p_tier;
  if v_amount is null then raise exception 'tier_not_found'; end if;
  select credits_roll_over into v_roll from settings;
  select credits, pending_penalty into v_old, v_pen from profiles where id = p_member for update;
  if v_old is null then raise exception 'member_not_found'; end if;

  update profiles set tier_id = p_tier, membership_status = 'active', pending_penalty = 0 where id = p_member;
  if not v_roll and v_old > 0 then
    perform _change_credits(p_member, -v_old, 'expired');
  end if;
  v_bal := _change_credits(p_member, v_amount, 'monthly_allocation');
  if v_pen > 0 then
    v_bal := _change_credits(p_member, -least(v_pen, v_bal), 'no_show_penalty');
  end if;
  return v_bal;
end $$;

-- ---------- private member notes (admins only) ----------
create table public.member_notes (
  id         uuid primary key default gen_random_uuid(),
  member_id  uuid not null references public.profiles(id) on delete cascade,
  author_id  uuid references public.profiles(id) on delete set null,
  body       text not null,
  created_at timestamptz not null default now()
);
create index member_notes_member on public.member_notes (member_id, created_at desc);
alter table public.member_notes enable row level security;
create policy member_notes_admin on public.member_notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.member_notes from anon;
create function public._note_author() returns trigger language plpgsql as $$
begin new.author_id := auth.uid(); return new; end $$;
create trigger member_notes_author before insert on public.member_notes
  for each row execute function public._note_author();

-- consent to the studio keeping health notes (GDPR: health data needs explicit consent)
alter table public.profiles add column health_notes_consent boolean not null default false;
grant update (health_notes_consent) on public.profiles to authenticated;

-- ---------- messages: push and email ----------
alter table public.notifications
  add column kind        text not null default 'general',   -- confirmation / reminder / waitlist / cancelled / announcement / general
  add column send_email  boolean not null default true,
  add column email_sent_at timestamptz,
  add column session_id  uuid references public.sessions(id) on delete cascade;
-- one reminder per member per class
create unique index notifications_one_reminder on public.notifications (member_id, session_id)
  where kind = 'reminder';
alter table public.profiles add column email_opt_in boolean not null default true;
grant update (email_opt_in) on public.profiles to authenticated;

create or replace function public._notify(p_member uuid, p_title text, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (member_id, title, body) values (p_member, p_title, p_body)
$$;
revoke execute on function public._notify(uuid,text,text) from public, anon, authenticated;

-- confirmation when a booking is made (by the member, or from the waiting list)
create function public._booking_confirmation() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if new.status = 'booked' and (tg_op = 'INSERT' or old.status = 'waitlist') then
    select se.starts_at, se.location, ct.name into s
      from sessions se join class_types ct on ct.id = se.class_type_id where se.id = new.session_id;
    if tg_op = 'INSERT' then  -- waiting-list promotions already send "You're in!"
      insert into notifications (member_id, session_id, kind, title, body)
      values (new.member_id, new.session_id, 'confirmation', 'Booking confirmed',
        s.name || ', ' || to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon "at" HH24:MI') ||
        ', ' || s.location || '. Cancel up to ' ||
        (select cancel_window_hours from settings) || ' hours before to keep your credit.');
    end if;
  end if;
  return new;
end $$;
create trigger bookings_confirmation after insert or update of status on public.bookings
  for each row execute function public._booking_confirmation();

-- reminders: queued by a scheduled job shortly before class
create function public.queue_reminders() returns int
language sql security definer set search_path = public as $$
  with due as (
    insert into notifications (member_id, session_id, kind, title, body)
    select b.member_id, se.id, 'reminder', 'Class soon',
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
revoke execute on function public.queue_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('queue-reminders', '*/5 * * * *', 'select public.queue_reminders()');
  end if;
end $$;

-- ---------- rescheduling ----------
-- move a booking to another class in one step. Free when done before the cancellation window;
-- inside the window it counts as a late cancel (credit kept by the studio) plus a new booking.
create function public.reschedule_booking(p_booking uuid, p_new_session uuid)
returns public.bookings language plpgsql security definer set search_path = public as $$
declare b bookings; nb bookings;
begin
  select * into b from bookings where id = p_booking;
  if not found or b.member_id <> auth.uid() then raise exception 'booking_not_found'; end if;
  if b.session_id = p_new_session then raise exception 'already_booked'; end if;
  perform cancel_booking(p_booking);     -- applies the refund rule and fills the old spot
  nb := book_class(p_new_session);       -- books, or joins the waiting list if full
  return nb;
end $$;
revoke execute on function public.reschedule_booking(uuid,uuid) from public, anon;
grant execute on function public.reschedule_booking(uuid,uuid), public.admin_set_attendance(uuid,boolean) to authenticated;
revoke execute on function public.admin_set_attendance(uuid,boolean) from public, anon;

-- ---------- payments record (written by the Stripe / GoCardless webhooks) ----------
create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid references public.profiles(id) on delete set null,
  provider     text not null check (provider in ('stripe','gocardless')),
  provider_ref text not null unique,
  amount_pence int  not null,
  description  text not null default '',
  paid_at      timestamptz not null default now()
);
alter table public.payments enable row level security;
create policy payments_read on public.payments for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.payments from authenticated, anon;

-- ---------- reports for the dashboard ----------
create function public.admin_report(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select jsonb_build_object(
    'classes_run', (select count(*) from sessions where starts_at between p_from and p_to and not cancelled),
    'bookings',    (select count(*) from bookings b join sessions s on s.id = b.session_id
                     where s.starts_at between p_from and p_to and b.status in ('booked','attended','no_show')),
    'attended',    (select count(*) from bookings b join sessions s on s.id = b.session_id
                     where s.starts_at between p_from and p_to and b.status = 'attended'),
    'no_shows',    (select count(*) from bookings b join sessions s on s.id = b.session_id
                     where s.starts_at between p_from and p_to and b.status = 'no_show'),
    'late_cancels',(select count(*) from bookings b join sessions s on s.id = b.session_id
                     where s.starts_at between p_from and p_to and b.status = 'cancelled'
                       and not b.credit_refunded and b.credits_spent > 0),
    'fill_rate',   (select round(100.0 * count(b.id) filter (where b.status in ('booked','attended','no_show'))
                            / nullif(sum(distinct_cap.capacity), 0), 1)
                      from (select id, capacity from sessions where starts_at between p_from and p_to and not cancelled) distinct_cap
                      left join bookings b on b.session_id = distinct_cap.id),
    'revenue_pence',(select coalesce(sum(amount_pence), 0) from payments where paid_at between p_from and p_to),
    'active_members',(select count(*) from profiles where membership_status = 'active'),
    'members_by_tier',(select coalesce(jsonb_object_agg(t.name, c.n), '{}'::jsonb)
                        from (select tier_id, count(*) n from profiles where membership_status = 'active' group by tier_id) c
                        join tiers t on t.id = c.tier_id),
    'popular_classes',(select coalesce(jsonb_agg(x order by x->>'booked' desc), '[]'::jsonb) from (
                        select jsonb_build_object('name', ct.name,
                               'booked', count(b.id) filter (where b.status in ('booked','attended','no_show')),
                               'classes', count(distinct s.id)) x
                          from sessions s join class_types ct on ct.id = s.class_type_id
                          left join bookings b on b.session_id = s.id
                         where s.starts_at between p_from and p_to and not s.cancelled
                         group by ct.name) q),
    'busiest_times',(select coalesce(jsonb_agg(x), '[]'::jsonb) from (
                        select jsonb_build_object('day', to_char(s.starts_at at time zone 'Europe/London', 'Dy'),
                               'time', to_char(s.starts_at at time zone 'Europe/London', 'HH24:MI'),
                               'avg_booked', round(avg(cnt), 1)) x
                          from (select s.id, s.starts_at,
                                       (select count(*) from bookings b where b.session_id = s.id
                                         and b.status in ('booked','attended','no_show')) cnt
                                  from sessions s where s.starts_at between p_from and p_to and not s.cancelled) s
                         group by to_char(s.starts_at at time zone 'Europe/London', 'Dy'),
                                  to_char(s.starts_at at time zone 'Europe/London', 'HH24:MI')
                         order by avg(cnt) desc limit 5) q)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_report(timestamptz,timestamptz) from public, anon;
grant execute on function public.admin_report(timestamptz,timestamptz) to authenticated;
