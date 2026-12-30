-- Starting credits now include one month in advance (Fatima, 30 Dec): the message says so.
create or replace function public._grant_starting_credits(p_member uuid, p_credits int, p_monthly int, p_next date) returns boolean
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
    values (p_member, 'credits', 'Your credits are in',
            'We''ve added ' || p_credits || ' credit' || case when p_credits = 1 then '' else 's' end ||
            ', ready for booking: enough to cover you until your first payment in the app (' ||
            trim(to_char(p_next, 'FMDD')) ||
            case when extract(day from p_next) in (11, 12, 13) then 'th'
                 when extract(day from p_next)::int % 10 = 1 then 'st'
                 when extract(day from p_next)::int % 10 = 2 then 'nd'
                 when extract(day from p_next)::int % 10 = 3 then 'rd' else 'th' end ||
            ' ' || trim(to_char(p_next, 'FMMonth')) || '), plus a month in advance. ' ||
            'From then on, each monthly payment tops you up for the month ahead.',
            false);
  end if;
  return true;
end $$;
revoke all on function public._grant_starting_credits(uuid, int, int, date) from public, anon, authenticated;
grant execute on function public._grant_starting_credits(uuid, int, int, date) to service_role;
