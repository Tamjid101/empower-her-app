-- Fixes from a code review of the app (Dec 2026).

-- 1. A phone's push token belongs to whoever is signed in on it now. Saving it takes it off
--    anyone else who used the same phone before, so they stop getting her messages (and she theirs).
create function public.save_expo_push_token(p_token text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_token is null or p_token = '' then
    update profiles set expo_push_token = null where id = auth.uid();
    return;
  end if;
  update profiles set expo_push_token = null where expo_push_token = p_token and id <> auth.uid();
  update profiles set expo_push_token = p_token where id = auth.uid();
end $$;
revoke all on function public.save_expo_push_token(text) from public, anon;
grant execute on function public.save_expo_push_token(text) to authenticated;

-- 2. Setting the status she already has does nothing, so she isn't told twice
--    (e.g. "Membership ended" from the app and again from GoCardless's own event).
create or replace function public.set_membership_status(p_member uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('active','past_due','cancelled','none') then raise exception 'bad_status'; end if;
  update profiles set membership_status = p_status where id = p_member and membership_status is distinct from p_status;
  if not found then return; end if;
  if p_status = 'past_due' then
    perform _notify(p_member, 'Payment didn''t go through',
      'We couldn''t take your membership payment. Please update your payment details in the app to keep booking.');
  elsif p_status = 'cancelled' then
    perform _notify(p_member, 'Membership ended',
      'Your membership has ended. You can still use any credits you have left. Choose a plan in the app to rejoin.');
  end if;
end $$;

-- 3. A payment that confirms after the membership was paused or cancelled still gives her the
--    credits she paid for, but doesn't switch the membership back on (p_reactivate = false).
drop function public.record_period_payment(text, uuid, uuid, text, text, integer, text);
drop function public.grant_period_credits(uuid, uuid);

create function public.grant_period_credits(p_member uuid, p_tier uuid, p_reactivate boolean default true) returns integer
language plpgsql security definer set search_path = public as $$
declare v_amount int; v_pen int; v_bal int;
begin
  select monthly_credits into v_amount from tiers where id = p_tier;
  if v_amount is null then raise exception 'tier_not_found'; end if;
  select pending_penalty into v_pen from profiles where id = p_member for update;
  if not found then raise exception 'member_not_found'; end if;
  if p_reactivate then
    if (select membership_status from profiles where id = p_member) = 'paused' then
      perform _set_paused(p_member, false);
    end if;
    update profiles set tier_id = p_tier, membership_status = 'active', pending_penalty = 0 where id = p_member;
  else
    update profiles set pending_penalty = 0 where id = p_member;
  end if;
  v_bal := _change_credits(p_member, v_amount, 'monthly_allocation');
  if v_pen > 0 and v_bal > 0 then
    v_bal := _change_credits(p_member, -least(v_pen, v_bal), 'no_show_penalty');
  end if;
  update strikes set penalty_applied = true
   where member_id = p_member and penalty > 0 and not waived and not penalty_applied;
  return v_bal;
end $$;

create function public.record_period_payment(p_event text, p_member uuid, p_tier uuid, p_provider text, p_ref text,
                                             p_amount integer, p_description text default '', p_reactivate boolean default true)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into processed_events (id) values (p_event) on conflict do nothing;
  if not found then return false; end if;
  insert into payments (member_id, provider, provider_ref, amount_pence, description)
  values (p_member, p_provider, p_ref, p_amount, p_description)
  on conflict (provider_ref) do nothing;
  if not found then return false; end if;  -- same payment reported by a different event
  perform grant_period_credits(p_member, p_tier, p_reactivate);
  return true;
end $$;

revoke all on function public.grant_period_credits(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.record_period_payment(text, uuid, uuid, text, text, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.grant_period_credits(uuid, uuid, boolean) to service_role;
grant execute on function public.record_period_payment(text, uuid, uuid, text, text, integer, text, boolean) to service_role;

-- 4. When an old, unpaid Stripe checkout page expires, only release the space if it was held for
--    that page. If she opened a newer checkout since, the hold was extended past p_until: keep it.
drop function public.release_payment_hold(uuid, uuid);
create function public.release_payment_hold(p_member uuid, p_session uuid, p_until timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from seat_holds
   where session_id = p_session and member_id = p_member and reason = 'payment'
     and (p_until is null or expires_at <= p_until + interval '1 minute');
  if found then perform _promote_waitlist(p_session); end if;
end $$;
revoke all on function public.release_payment_hold(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.release_payment_hold(uuid, uuid, timestamptz) to service_role;

-- 5. Sending messages: a batch is "claimed" for 10 minutes rather than marked sent up front.
--    Each message is marked sent once it has gone out, so if sending stops partway the rest are
--    picked up again on a later run instead of being lost.
alter table public.notifications add column claimed_at timestamptz;

create or replace function public.claim_notifications(p_limit integer default 100) returns setof public.notifications
language sql security definer set search_path = public as $$
  update notifications n set claimed_at = now()
   where n.id in (select id from notifications where sent_at is null
                   and (claimed_at is null or claimed_at < now() - interval '10 minutes')
                   and created_at > now() - interval '1 day'   -- don't send stale messages after an outage
                   order by id limit p_limit for update skip locked)
  returning n.*;
$$;
