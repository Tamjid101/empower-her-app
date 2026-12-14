-- Members carried over from Bookwhen.
-- Fatima's Bookwhen export is loaded into member_imports (by the studio, not by members).
-- Nobody is emailed or signed up by the import. When a member first signs in to the app with
-- the same email, her name, phone and any credits she still had are applied, and she's told.
-- Rows added after she has already signed up are applied straight away.

create table public.member_imports (
  email       text primary key check (email = lower(btrim(email)) and email like '%@%'),
  full_name   text not null default '',
  phone       text,
  credits     int  not null default 0 check (credits >= 0),
  plan        text,                                  -- her Bookwhen plan or pass, for reference
  source      text not null default 'bookwhen',
  imported_at timestamptz not null default now(),
  claimed_by  uuid references public.profiles(id) on delete set null,
  claimed_at  timestamptz
);
alter table public.member_imports enable row level security;
create policy member_imports_admin on public.member_imports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.member_imports from anon;

create function public._apply_member_import(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p profiles; i member_imports;
begin
  select * into p from profiles where id = p_member;
  if not found or p.email is null then return; end if;
  select * into i from member_imports where email = lower(btrim(p.email)) and claimed_by is null for update;
  if not found then return; end if;
  update profiles set
    full_name = case when btrim(full_name) = '' then i.full_name else full_name end,
    phone     = coalesce(phone, nullif(btrim(i.phone), ''))
  where id = p_member;
  if i.credits > 0 then
    perform _change_credits(p_member, i.credits, 'bookwhen_import');
  end if;
  update member_imports set claimed_by = p_member, claimed_at = now() where email = i.email;
  perform _notify(p_member, 'Welcome to the Empower Her app',
    'Your details have come across from Bookwhen' ||
    case when i.credits > 0
      then ', including your ' || i.credits || case when i.credits = 1 then ' credit' else ' credits' end || '.'
      else '.' end ||
    ' Book, cancel and check in for classes here from now on.');
end $$;
revoke execute on function public._apply_member_import(uuid) from public, anon, authenticated;

-- a new member signs up
create function public._profile_claims_import() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform _apply_member_import(new.id);
  return new;
end $$;
create trigger profiles_claim_import after insert on public.profiles
  for each row execute function public._profile_claims_import();

-- an import row for someone who has already signed up
create function public._import_claims_profile() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from profiles where lower(btrim(email)) = new.email;
  if v_id is not null then perform _apply_member_import(v_id); end if;
  return new;
end $$;
create trigger member_imports_claim after insert on public.member_imports
  for each row execute function public._import_claims_profile();
