-- Empower Her Club: core tables.
-- Runs on Supabase (Postgres 15+). auth.users and auth.uid() come from Supabase Auth.

create extension if not exists pgcrypto;

-- ---------- settings (one row) ----------
create table public.settings (
  id                    boolean primary key default true check (id),
  cancel_window_hours   int  not null default 24,  -- cancel earlier than this and the credit comes back
  checkin_opens_minutes int  not null default 60,  -- check-in opens this long before class
  default_capacity      int  not null default 7,
  studio_name           text not null default 'Empower Her Club',
  studio_address        text not null default 'Private Studio Gym, Woodford IG8 0AX',
  credits_roll_over     boolean not null default false -- false: unused credits reset each billing period
);
insert into public.settings default values;

-- ---------- memberships ----------
create table public.tiers (
  id               uuid primary key default gen_random_uuid(),
  name             text not null unique,          -- Bronze / Silver / Gold
  monthly_credits  int  not null check (monthly_credits >= 0),
  price_pence      int  not null default 0 check (price_pence >= 0),
  stripe_price_id  text unique,                   -- links a Stripe subscription to this tier
  gocardless_ref   text unique,                   -- matches GoCardless subscription metadata.tier
  sort_order       int  not null default 0,
  active           boolean not null default true
);

-- ---------- people ----------
create table public.profiles (
  id                      uuid primary key references auth.users(id) on delete cascade,
  full_name               text not null default '',
  email                   text,
  phone                   text,
  role                    text not null default 'member' check (role in ('member','admin')),
  tier_id                 uuid references public.tiers(id),
  membership_status       text not null default 'none'
                          check (membership_status in ('none','active','past_due','cancelled')),
  credits                 int  not null default 0 check (credits >= 0),
  stripe_customer_id      text unique,
  gocardless_customer_id  text unique,
  expo_push_token         text,
  created_at              timestamptz not null default now()
);

create table public.trainers (
  id     uuid primary key default gen_random_uuid(),
  name   text not null,
  bio    text not null default '',
  active boolean not null default true
);

-- ---------- classes ----------
create table public.class_types (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,
  description   text not null default '',
  colour        text not null default '#E41F90',
  duration_min  int  not null default 60 check (duration_min > 0),
  credits_cost  int  not null default 1 check (credits_cost >= 0),
  active        boolean not null default true
);

create table public.sessions (
  id             uuid primary key default gen_random_uuid(),
  class_type_id  uuid not null references public.class_types(id),
  trainer_id     uuid references public.trainers(id),
  starts_at      timestamptz not null,
  capacity       int not null default 7 check (capacity > 0),
  location       text not null default 'Woodford studio',
  cancelled      boolean not null default false,
  notes          text not null default '',
  created_at     timestamptz not null default now()
);
create index sessions_starts_at on public.sessions (starts_at);

create table public.bookings (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.sessions(id) on delete cascade,
  member_id        uuid not null references public.profiles(id) on delete cascade,
  status           text not null check (status in ('booked','waitlist','cancelled','attended','no_show')),
  credits_spent    int  not null default 0,
  credit_refunded  boolean not null default false,
  checked_in_at    timestamptz,
  created_at       timestamptz not null default now(),   -- waitlist order
  updated_at       timestamptz not null default now()
);
-- a member holds at most one live booking (booked or waitlisted) per class
create unique index bookings_one_live on public.bookings (session_id, member_id)
  where status in ('booked','waitlist');
create index bookings_member on public.bookings (member_id, created_at desc);
create index bookings_session on public.bookings (session_id, status, created_at);

-- every credit change, for her records and for support questions
create table public.credit_ledger (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references public.profiles(id) on delete cascade,
  delta       int  not null,
  balance     int  not null,
  reason      text not null,   -- booking / refund / monthly_allocation / admin_adjustment / expired
  booking_id  uuid references public.bookings(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index credit_ledger_member on public.credit_ledger (member_id, created_at desc);

-- notifications waiting to be pushed by the send-push edge function
create table public.notifications (
  id          bigint generated always as identity primary key,
  member_id   uuid references public.profiles(id) on delete cascade, -- null = everyone
  title       text not null,
  body        text not null,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  error       text
);

-- payment events already handled, so a webhook retried by Stripe/GoCardless is not applied twice
create table public.processed_events (
  id         text primary key,   -- 'stripe:evt_…' / 'gocardless:EV…'
  created_at timestamptz not null default now()
);

-- new sign-ups get a profile automatically
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name',''));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
