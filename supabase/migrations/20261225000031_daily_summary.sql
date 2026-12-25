-- Daily summary email for the studio admin: at 8am UK, today's classes and yesterday's bookings,
-- cancellations, new members, new Direct Debits and payments. Switch off in Admin → Settings.

alter table public.settings add column daily_summary boolean not null default true;
alter table public.settings add column daily_summary_last date;       -- the day last sent, so it goes once

-- when a member's Direct Debit was linked (to list new ones in the summary)
alter table public.profiles add column dd_linked_at timestamptz;
create function public._dd_linked_at() returns trigger
language plpgsql as $$
begin
  if new.gocardless_subscription_id is not null and old.gocardless_subscription_id is distinct from new.gocardless_subscription_id then
    new.dd_linked_at := now();
  end if;
  return new;
end $$;
create trigger profiles_dd_linked_at before update of gocardless_subscription_id on public.profiles
  for each row execute function public._dd_linked_at();

-- everything for one day's summary (p_day = today in the UK; "yesterday" is the day before)
create function public._daily_summary(p_day date) returns jsonb
language sql stable security definer set search_path = public as $$
  with w as (
    select ((p_day - 1)::timestamp at time zone 'Europe/London') as y0,
           (p_day::timestamp at time zone 'Europe/London') as t0,
           ((p_day + 1)::timestamp at time zone 'Europe/London') as t1
  )
  select jsonb_build_object(
    'today', coalesce((
      select jsonb_agg(jsonb_build_object(
               'at', to_char(s.starts_at at time zone 'Europe/London', 'HH24:MI'),
               'class', ct.name,
               'booked', (select count(*) from bookings b where b.session_id = s.id and b.status in ('booked', 'attended')),
               'capacity', s.capacity,
               'waiting', (select count(*) from bookings b where b.session_id = s.id and b.status = 'waitlist'))
             order by s.starts_at)
        from sessions s join class_types ct on ct.id = s.class_type_id, w
       where s.starts_at >= w.t0 and s.starts_at < w.t1 and not s.cancelled), '[]'),
    'booked', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(p.full_name, ''), p.email), 'class', ct.name,
               'when', to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon HH24:MI')) order by b.created_at)
        from bookings b join profiles p on p.id = b.member_id join sessions s on s.id = b.session_id
        join class_types ct on ct.id = s.class_type_id, w
       where b.created_at >= w.y0 and b.created_at < w.t0 and b.status in ('booked', 'attended', 'cancelled', 'no_show')), '[]'),
    'waitlist', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(p.full_name, ''), p.email), 'class', ct.name,
               'when', to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon HH24:MI')) order by b.created_at)
        from bookings b join profiles p on p.id = b.member_id join sessions s on s.id = b.session_id
        join class_types ct on ct.id = s.class_type_id, w
       where b.created_at >= w.y0 and b.created_at < w.t0 and b.status = 'waitlist'), '[]'),
    'cancelled', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(p.full_name, ''), p.email), 'class', ct.name,
               'when', to_char(s.starts_at at time zone 'Europe/London', 'Dy DD Mon HH24:MI'),
               'late', not b.credit_refunded or s.starts_at - b.updated_at < interval '24 hours') order by b.updated_at)
        from bookings b join profiles p on p.id = b.member_id join sessions s on s.id = b.session_id
        join class_types ct on ct.id = s.class_type_id, w
       where b.status = 'cancelled' and b.updated_at >= w.y0 and b.updated_at < w.t0 and not s.cancelled), '[]'),
    'new_members', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(p.full_name, ''), p.email), 'referred', p.referred_by is not null) order by p.created_at)
        from profiles p, w where p.created_at >= w.y0 and p.created_at < w.t0 and p.role <> 'admin'), '[]'),
    'new_dd', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(p.full_name, ''), p.email), 'plan', t.name) order by p.dd_linked_at)
        from profiles p left join tiers t on t.id = p.tier_id, w
       where p.dd_linked_at >= w.y0 and p.dd_linked_at < w.t0), '[]'),
    'payments', (select jsonb_build_object('count', count(*), 'pence', coalesce(sum(amount_pence), 0))
                   from payments, w where paid_at >= w.y0 and paid_at < w.t0)
  );
$$;
revoke all on function public._daily_summary(date) from public, anon, authenticated;
grant execute on function public._daily_summary(date) to service_role;

-- the email goes out once a day; the scheduler asks at 7 and 8 GMT and the function only sends at
-- 8am UK time (so it's right in summer and winter)
select cron.schedule('daily-summary', '2 7,8 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/daily-summary',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret')),
    body := '{}'::jsonb)
$$);
