-- Two growth features Fatima asked for (Dec 2026).
--
-- 1. Google review prompt: after her 5th class a member is asked (once) to leave a Google review.
--    Fatima pastes her review link into Settings; nothing is shown until she does.
-- 2. Bring a friend: a member shares her link. A new member who joins through it gets her first
--    class free (1 credit). When the friend's first monthly payment goes through, they both get
--    1 free credit.

-- ---------------------------------------------------------------------------------------------
-- 1. Review prompt
-- ---------------------------------------------------------------------------------------------
alter table public.settings add column google_review_url text;
alter table public.profiles add column review_prompt_at timestamptz,        -- asked (5th class)
                            add column review_prompt_done_at timestamptz;   -- tapped review or "not now"

-- the member closes the card ("Leave a review" or "Not now"): don't show it again
create function public.review_prompt_done() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update profiles set review_prompt_done_at = coalesce(review_prompt_done_at, now()) where id = auth.uid();
end $$;
revoke all on function public.review_prompt_done() from public, anon;
grant execute on function public.review_prompt_done() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Bring a friend
-- ---------------------------------------------------------------------------------------------
alter table public.profiles add column referral_code text unique,
                            add column referred_by uuid references public.profiles(id) on delete set null,
                            add column referral_rewarded_at timestamptz;

-- her own code, made the first time she shares: her first name plus 4 characters, e.g. AMIRA7K2Q
create function public.my_referral_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text; v_name text; tries int := 0;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select referral_code, upper(regexp_replace(split_part(coalesce(full_name, ''), ' ', 1), '[^A-Za-z]', '', 'g'))
    into c, v_name from profiles where id = auth.uid();
  if c is not null then return c; end if;
  loop
    c := left(coalesce(nullif(v_name, ''), 'FRIEND'), 10) ||
         upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
    begin
      update profiles set referral_code = c where id = auth.uid();
      return c;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 5 then raise; end if;
    end;
  end loop;
end $$;
revoke all on function public.my_referral_code() from public, anon;
grant execute on function public.my_referral_code() to authenticated;

-- a new member joined through a friend's link. Only for someone genuinely new: joined in the last
-- 14 days, not carried over from Bookwhen, never booked or paid, not already referred, not herself.
create function public.claim_referral(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare me profiles; friend profiles;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into me from profiles where id = auth.uid() for update;
  select * into friend from profiles where referral_code = upper(btrim(coalesce(p_code, '')));
  if friend.id is null then return 'unknown_code'; end if;
  if friend.id = me.id then return 'own_code'; end if;
  if me.referred_by is not null then return 'already_referred'; end if;
  if me.created_at < now() - interval '14 days'
     or exists (select 1 from member_imports where claimed_by = me.id)
     or exists (select 1 from bookings where member_id = me.id and status <> 'waitlist')
     or exists (select 1 from payments where member_id = me.id) then
    return 'not_new';
  end if;
  update profiles set referred_by = friend.id where id = me.id;
  perform _change_credits(me.id, 1, 'referral_welcome');
  perform _notify(me.id, 'Your first class is on us!',
    'Welcome to Empower Her! ' || coalesce(nullif(split_part(friend.full_name, ' ', 1), ''), 'Your friend') ||
    ' invited you, so your first class is free: there''s a credit waiting in your account. Book any class in the app.');
  return 'ok';
end $$;
revoke all on function public.claim_referral(text) from public, anon;
grant execute on function public.claim_referral(text) to authenticated;

-- how many friends she has brought, and how many have joined a monthly plan
create function public.my_referrals() returns table (joined int, rewarded int)
language sql stable security definer set search_path = public as $$
  select count(*)::int, count(*) filter (where referral_rewarded_at is not null)::int
    from profiles where referred_by = auth.uid();
$$;
revoke all on function public.my_referrals() from public, anon;
grant execute on function public.my_referrals() to authenticated;

-- the friend's first monthly payment: 1 free credit each, once
create function public._referral_reward(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles; friend profiles;
begin
  select * into me from profiles where id = p_member for update;
  if me.referred_by is null or me.referral_rewarded_at is not null then return; end if;
  select * into friend from profiles where id = me.referred_by;
  update profiles set referral_rewarded_at = now() where id = me.id;
  perform _change_credits(me.id, 1, 'referral');
  perform _notify(me.id, 'A free class for you',
    'Thanks for joining a monthly plan! As you were invited by a friend, here''s an extra free class.');
  if friend.id is not null then
    perform _change_credits(friend.id, 1, 'referral');
    perform _notify(friend.id, 'Your friend joined! 🎉',
      coalesce(nullif(split_part(me.full_name, ' ', 1), ''), 'Your friend') ||
      ' has joined Empower Her on a monthly plan, so you''ve both got a free class. Thank you for spreading the word!');
  end if;
end $$;
revoke all on function public._referral_reward(uuid) from public, anon, authenticated;

-- monthly payments: after giving the month's credits, the bring-a-friend reward if it's due
create or replace function public.record_period_payment(p_event text, p_member uuid, p_tier uuid, p_provider text, p_ref text,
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
  perform _referral_reward(p_member);
  return true;
end $$;

-- 1 (again): the 5th class marks her as ready to be asked for a review, with a message
create or replace function public._check_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int; m int;
begin
  if new.status = 'attended' and old.status is distinct from 'attended' then
    select count(*) into v_n from bookings where member_id = new.member_id and status = 'attended';
    foreach m in array array[25, 50, 100, 200] loop
      exit when m > v_n;
      insert into member_milestones (member_id, classes) values (new.member_id, m) on conflict do nothing;
      if found then
        perform _notify(new.member_id, m || ' classes!',
          'You''ve completed ' || m || ' classes with Empower Her. That''s something to be proud of. Keep going!');
      end if;
    end loop;
    if v_n >= 5 and (select google_review_url from settings) is not null then
      update profiles set review_prompt_at = now()
       where id = new.member_id and review_prompt_at is null and review_prompt_done_at is null;
      if found then
        perform _notify(new.member_id, 'Loving Empower Her?',
          'You''ve done 5 classes, amazing! If you''re enjoying them, a quick Google review would mean the world to us. Open the app to leave one.');
      end if;
    end if;
  end if;
  return new;
end $$;
