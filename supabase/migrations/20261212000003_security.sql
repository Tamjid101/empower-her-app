-- Empower Her Club: who can see and change what.
-- Members see the timetable and their own data. Admins (role = 'admin') manage everything.
-- Bookings and credits only change through the functions in the booking-logic migration.

alter table public.settings        enable row level security;
alter table public.tiers           enable row level security;
alter table public.profiles        enable row level security;
alter table public.trainers        enable row level security;
alter table public.class_types     enable row level security;
alter table public.sessions        enable row level security;
alter table public.bookings        enable row level security;
alter table public.credit_ledger   enable row level security;
alter table public.notifications   enable row level security;
alter table public.processed_events enable row level security;  -- no policies: server only

-- shared reference data: any signed-in member can read, admins can change
do $$
declare t text;
begin
  foreach t in array array['settings','tiers','trainers','class_types','sessions'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (true)', t);
    execute format('create policy %1$s_admin on public.%1$s for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- profiles: your own, or everyone's if you're an admin
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
-- members may only change these columns; role, tier, credits and payment ids change through functions
revoke update on public.profiles from authenticated, anon;
grant update (full_name, phone, expo_push_token) on public.profiles to authenticated;

-- bookings and credit history: read your own (admins read all); no direct writes
create policy bookings_read on public.bookings for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
create policy ledger_read on public.credit_ledger for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.bookings, public.credit_ledger from authenticated, anon;

-- notifications: your own and announcements to everyone
create policy notifications_read on public.notifications for select to authenticated
  using (member_id = auth.uid() or member_id is null or public.is_admin());
revoke insert, update, delete on public.notifications from authenticated, anon;

-- nothing is readable without signing in
revoke all on all tables in schema public from anon;

-- internal helpers can't be called from the app
revoke execute on function public._change_credits(uuid,int,text,uuid) from public, anon, authenticated;
revoke execute on function public._notify(uuid,text,text) from public, anon, authenticated;
revoke execute on function public._seats_taken(uuid) from public, anon, authenticated;
revoke execute on function public._promote_waitlist(uuid) from public, anon, authenticated;
revoke execute on function public.grant_period_credits(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.close_finished_classes() from public, anon, authenticated;

-- the app's API
revoke execute on function public.book_class(uuid), public.cancel_booking(uuid), public.check_in(uuid),
  public.list_classes(timestamptz,timestamptz), public.admin_adjust_credits(uuid,int,text),
  public.admin_update_member(uuid,text,uuid,text), public.admin_cancel_class(uuid,text),
  public.admin_announce(text,text,uuid) from public, anon;
grant execute on function public.book_class(uuid), public.cancel_booking(uuid), public.check_in(uuid),
  public.list_classes(timestamptz,timestamptz), public.is_admin(), public.admin_adjust_credits(uuid,int,text),
  public.admin_update_member(uuid,text,uuid,text), public.admin_cancel_class(uuid,text),
  public.admin_announce(text,text,uuid) to authenticated;
