-- "Sync my classes to my calendar": each member gets a private calendar link. Her calendar app
-- subscribes once and then shows every class she books (and drops ones she cancels) by itself.
-- The link is unguessable and only shows her own bookings.
alter table public.profiles add column calendar_token uuid unique;

-- her link's secret, made the first time she asks for it
create function public.my_calendar_token() returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update profiles set calendar_token = coalesce(calendar_token, gen_random_uuid())
   where id = auth.uid() returning calendar_token into t;
  return t;
end $$;
revoke all on function public.my_calendar_token() from public, anon;
grant execute on function public.my_calendar_token() to authenticated;
