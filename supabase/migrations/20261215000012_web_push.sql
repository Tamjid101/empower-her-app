-- Phone notifications for the web app (installed from the browser).
-- Each phone or browser that turns notifications on gets a subscription here; send-notifications
-- sends to them alongside the phone app's Expo push and email.

create table public.web_push_subscriptions (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index web_push_member on public.web_push_subscriptions (member_id);
alter table public.web_push_subscriptions enable row level security;
create policy web_push_own_read on public.web_push_subscriptions for select to authenticated
  using (member_id = auth.uid());
revoke all on public.web_push_subscriptions from anon;
revoke insert, update, delete on public.web_push_subscriptions from authenticated;

-- save this phone's subscription for the signed-in member (a shared phone moves to whoever signed in last)
create function public.save_web_push(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 2000 or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'bad_subscription';
  end if;
  insert into web_push_subscriptions (member_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end $$;

create function public.remove_web_push(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from web_push_subscriptions where endpoint = p_endpoint and member_id = auth.uid();
$$;

revoke execute on function public.save_web_push(text,text,text,text), public.remove_web_push(text) from public, anon;
grant execute on function public.save_web_push(text,text,text,text), public.remove_web_push(text) to authenticated;
