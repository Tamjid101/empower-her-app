-- Unread messages badge: remember when she last opened Messages; anything newer is unread
-- (her own messages and studio announcements to everyone).
alter table public.profiles add column messages_seen_at timestamptz not null default now();

create function public.my_unread_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from notifications n
   where (n.member_id = auth.uid() or n.member_id is null)
     and n.created_at > (select messages_seen_at from profiles where id = auth.uid());
$$;
revoke all on function public.my_unread_count() from public, anon;
grant execute on function public.my_unread_count() to authenticated;

create function public.mark_messages_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update profiles set messages_seen_at = now() where id = auth.uid();
end $$;
revoke all on function public.mark_messages_seen() from public, anon;
grant execute on function public.mark_messages_seen() to authenticated;
