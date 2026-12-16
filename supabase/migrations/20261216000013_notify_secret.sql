-- The scheduler now signs its call to send-notifications with a dedicated secret (vault: notify_secret,
-- function secret: NOTIFY_SECRET) instead of the service role key, whose function-side value can differ
-- from the copy in the vault.
select cron.schedule('send-notifications', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret')),
    body := '{}'::jsonb)
  where exists (select 1 from public.notifications where sent_at is null)
$$);
