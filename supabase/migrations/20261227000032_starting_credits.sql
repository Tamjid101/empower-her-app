-- Starting credits for launch (Fatima's choice, "option A"): members who already pay a monthly
-- Direct Debit get their fair share of their plan's credits for the days between booking opening
-- (or the day they're linked, if later) and the day their first in-app payment's credits arrive.
-- Worked out by the starting-credits function from each member's next GoCardless payment date.
-- Given once per member; safe to run again for members linked later.

create table public.starting_credit_grants (
  member_id   uuid primary key references public.profiles(id) on delete cascade,
  credits     int  not null check (credits >= 0),
  monthly     int  not null,
  next_charge date not null,
  granted_at  timestamptz not null default now()
);
alter table public.starting_credit_grants enable row level security;   -- read only through the function
revoke all on public.starting_credit_grants from anon, authenticated;

-- give one member her starting credits (once), with a message to say so
create function public._grant_starting_credits(p_member uuid, p_credits int, p_monthly int, p_next date) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into starting_credit_grants (member_id, credits, monthly, next_charge)
  values (p_member, greatest(p_credits, 0), p_monthly, p_next)
  on conflict (member_id) do nothing;
  if not found then return false; end if;   -- already given
  if p_credits > 0 then
    perform _change_credits(p_member, p_credits, 'starting_credits');
    -- in the app and by push; no email (keeps launch-day email volume down)
    insert into notifications (member_id, kind, title, body, send_email)
    values (p_member, 'credits', 'Your starting credits are in',
            'We''ve added ' || p_credits || ' credit' || case when p_credits = 1 then '' else 's' end ||
            ' to cover you until your first payment in the app (' ||
            trim(to_char(p_next, 'FMDD')) ||
            case when extract(day from p_next) in (11, 12, 13) then 'th'
                 when extract(day from p_next)::int % 10 = 1 then 'st'
                 when extract(day from p_next)::int % 10 = 2 then 'nd'
                 when extract(day from p_next)::int % 10 = 3 then 'rd' else 'th' end ||
            ' ' || trim(to_char(p_next, 'FMMonth')) || '). Then your monthly credits arrive as usual.',
            false);
  end if;
  return true;
end $$;
revoke all on function public._grant_starting_credits(uuid, int, int, date) from public, anon, authenticated;
grant execute on function public._grant_starting_credits(uuid, int, int, date) to service_role;
