-- One month's notice to cancel (Fatima, 30 Dec): "As class credits are allocated one month in advance,
-- all membership cancellations require one month's notice. Your final Direct Debit will be collected as
-- normal, and you will retain access to your class credits for that final month."
-- Cancelling books her next Direct Debit as the final one; once it's collected, the Direct Debit is
-- stopped (by the GoCardless webhook) and her membership ends.

alter table public.profiles add column cancel_requested_at timestamptz, add column final_payment_date date;

-- does she already hold the credits for the month after this one? (members are a month ahead)
create function public._is_month_ahead(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from credit_lots
                  where member_id = p_member and source = 'membership' and usable_from is not null
                    and granted_at > now() - interval '75 days' and usable_from + interval '1 month' > now())
$$;
revoke all on function public._is_month_ahead(uuid) from public, anon, authenticated;

create or replace function public.record_period_payment(p_event text, p_member uuid, p_tier uuid, p_provider text, p_ref text, p_amount integer, p_description text default ''::text, p_reactivate boolean default true)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into processed_events (id) values (p_event) on conflict do nothing;
  if not found then return false; end if;
  insert into payments (member_id, provider, provider_ref, amount_pence, description)
  values (p_member, p_provider, p_ref, p_amount, p_description)
  on conflict (provider_ref) do nothing;
  if not found then return false; end if;  -- same payment reported by a different event

  -- her final payment after giving notice: it pays for the month of credits she already has
  if (select cancel_requested_at from profiles where id = p_member) is not null then
    if not _is_month_ahead(p_member) then
      perform grant_period_credits(p_member, p_tier, false);   -- not a month ahead: this month's credits, as usual
    end if;
    perform _notify(p_member, 'Final payment received',
      'Thanks! Your final Direct Debit has been collected, so no more payments will be taken. Your class credits are yours to use for this final month.');
    return true;
  end if;

  perform grant_period_credits(p_member, p_tier, p_reactivate);
  perform _referral_reward(p_member);
  return true;
end $$;
