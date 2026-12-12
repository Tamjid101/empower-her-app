-- Payments from webhooks, and the queue of messages to send by push and email.
-- Everything here is called by server functions with the service role key, never by the app.

-- ---------- payments ----------

-- A paid month: record the payment and top up credits, once per provider event.
-- Returns false if this event was already handled (providers retry webhooks).
create function public.record_period_payment(
  p_event text, p_member uuid, p_tier uuid, p_provider text, p_ref text, p_amount int, p_description text default ''
) returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into processed_events (id) values (p_event) on conflict do nothing;
  if not found then return false; end if;
  insert into payments (member_id, provider, provider_ref, amount_pence, description)
  values (p_member, p_provider, p_ref, p_amount, p_description)
  on conflict (provider_ref) do nothing;
  if not found then return false; end if;  -- same payment reported by a different event
  perform grant_period_credits(p_member, p_tier);
  return true;
end $$;

-- payment failed / subscription ended: members keep the credits they have,
-- but can't renew until payment is fixed
create function public.set_membership_status(p_member uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('active','past_due','cancelled','none') then raise exception 'bad_status'; end if;
  update profiles set membership_status = p_status where id = p_member;
  if p_status = 'past_due' then
    perform _notify(p_member, 'Payment didn''t go through',
      'We couldn''t take your membership payment. Please update your payment details in the app to keep booking.');
  elsif p_status = 'cancelled' then
    perform _notify(p_member, 'Membership ended',
      'Your membership has ended. You can still use any credits you have left. Choose a plan in the app to rejoin.');
  end if;
end $$;

revoke execute on function public.record_period_payment(text,uuid,uuid,text,text,int,text) from public, anon, authenticated;
revoke execute on function public.set_membership_status(uuid,text) from public, anon, authenticated;
grant execute on function public.record_period_payment(text,uuid,uuid,text,text,int,text), public.set_membership_status(uuid,text) to service_role;

-- ---------- messages ----------

-- announcements to everyone are their own kind
create or replace function public.admin_announce(p_title text, p_body text, p_member uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  insert into notifications (member_id, title, body, kind)
  values (p_member, p_title, p_body, case when p_member is null then 'announcement' else 'general' end);
end $$;

-- Take a batch of unsent messages for the sender. Marks them sent straight away, so two
-- runs at once never send the same message twice; send errors are written back to `error`.
create function public.claim_notifications(p_limit int default 100)
returns setof public.notifications language sql security definer set search_path = public as $$
  update notifications n set sent_at = now()
   where n.id in (select id from notifications where sent_at is null
                   and created_at > now() - interval '1 day'   -- don't send stale messages after an outage
                   order by id limit p_limit for update skip locked)
  returning n.*;
$$;
revoke execute on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;

-- the sender runs every minute, if the project has pg_cron and pg_net and the two vault
-- secrets `project_url` and `service_role_key` (see README)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
    perform cron.schedule('send-notifications', '* * * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-notifications',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
        body := '{}'::jsonb)
      where exists (select 1 from public.notifications where sent_at is null)
    $job$);
  end if;
end $$;
