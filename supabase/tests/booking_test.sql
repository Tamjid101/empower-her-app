-- Booking rules tests. Run with: supabase/tests/run.sh
-- Each check raises an error with a plain message if a rule is broken.
\set ON_ERROR_STOP on
set client_min_messages = notice;

create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAILED: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;

create function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false);
end $$;

-- empty a member's credits (test set-up only)
create function pg_temp.zero(p uuid) returns void language sql as $$
  update credit_lots set remaining = 0 where member_id = p;
  update profiles set credits = 0 where id = p;
$$;

create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

-- booking is open for these tests (the launch countdown is tested on its own at the end)
do $$ begin if exists (select 1 from information_schema.columns where table_name = 'settings' and column_name = 'bookings_open_at') then execute 'update settings set bookings_open_at = null'; end if; end $$;

-- people: an admin and eight members
insert into auth.users (id, email, raw_user_meta_data)
select ('00000000-0000-0000-0000-00000000000' || i)::uuid, 'm' || i || '@test.local', jsonb_build_object('full_name', 'Member ' || i)
from generate_series(0, 9) i;
update profiles set role = 'admin' where id = '00000000-0000-0000-0000-000000000000';

select pg_temp.ok((select count(*) from profiles where email like '%@test.local') = 10, 'a profile is created for every sign-up');

-- everyone gets Bronze credits (4) through the billing path
select grant_period_credits(id, (select id from tiers where name = 'Bronze'))
from profiles where role = 'member' and email like '%@test.local';
select pg_temp.ok((select bool_and(credits = 4 and membership_status = 'active') from profiles where role = 'member' and email like '%@test.local'),
  'Bronze members start the month with 4 credits');

-- two test classes: one in 3 days (outside the 24h window), one in 3 hours (inside it)
insert into sessions (id, class_type_id, trainer_id, starts_at, capacity)
values
  ('11111111-0000-0000-0000-000000000001', (select id from class_types where name = 'Strength & Conditioning'),
   (select id from trainers limit 1), now() + interval '3 days', 7),
  ('11111111-0000-0000-0000-000000000002', (select id from class_types where name = 'Boxing & Endurance'),
   (select id from trainers limit 1), now() + interval '3 hours', 2);

\set far '\'11111111-0000-0000-0000-000000000001\''
\set soon '\'11111111-0000-0000-0000-000000000002\''

set role authenticated;

-- 1. booking takes a credit
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select book_class(:far);
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 3, 'booking a class uses 1 credit');
select pg_temp.ok(pg_temp.err($q$select book_class('11111111-0000-0000-0000-000000000001')$q$) like '%already_booked%',
  'you can''t book the same class twice');

-- 2. members can't see each other or touch credits directly
select pg_temp.ok((select count(*) from profiles) = 1, 'a member only sees her own profile');
select pg_temp.ok(pg_temp.err($q$update profiles set credits = 99 where id = auth.uid()$q$) is not null,
  'a member can''t give herself credits');
select pg_temp.ok(pg_temp.err($q$update profiles set role = 'admin' where id = auth.uid()$q$) is not null,
  'a member can''t make herself an admin');
select pg_temp.ok(pg_temp.err($q$insert into bookings (session_id, member_id, status) values ('11111111-0000-0000-0000-000000000001', auth.uid(), 'booked')$q$) is not null,
  'a member can''t write a booking directly');
select pg_temp.ok(pg_temp.err($q$select admin_adjust_credits(auth.uid(), 50)$q$) like '%not_allowed%',
  'admin tools are refused for members');
update profiles set full_name = 'Aisha K' where id = auth.uid();
select pg_temp.ok((select full_name from profiles where id = auth.uid()) = 'Aisha K', 'a member can change her own name');

-- 3. early cancel (class in 3 days) gives the credit back
select cancel_booking((select id from bookings where member_id = auth.uid() and status = 'booked'));
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 4, 'cancelling more than 24h before refunds the credit');

-- 4. fill the small class (2 spots) and build a waiting list
select pg_temp.as_user('00000000-0000-0000-0000-000000000001'); select book_class(:soon);
select pg_temp.as_user('00000000-0000-0000-0000-000000000002'); select book_class(:soon);
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
select pg_temp.ok((select status from book_class(:soon)) = 'waitlist', 'a full class puts you on the waiting list');
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 4, 'joining the waiting list doesn''t take a credit yet');
select pg_temp.as_user('00000000-0000-0000-0000-000000000004'); select book_class(:soon);
select pg_temp.ok((select my_waitlist_position from list_classes(now(), now() + interval '1 day')
                   where session_id = :soon) = 2, 'the timetable shows your waiting list position');
select pg_temp.ok((select seats_taken from list_classes(now(), now() + interval '1 day') where session_id = :soon) = 2,
  'the timetable shows spots taken');

-- 5. late cancel (class in 3 hours): her first this month is a strike with the credit back;
--    the first person on the list is offered the spot
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = :soon and status = 'booked'));
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 4, 'a first late cancellation this month gives the credit back (with a strike)');
reset role;
select pg_temp.ok(exists (select 1 from seat_holds where member_id = '00000000-0000-0000-0000-000000000003' and session_id = :soon)
  and not exists (select 1 from bookings where member_id = '00000000-0000-0000-0000-000000000003' and session_id = :soon
                  and status = 'booked'), 'the first person on the waiting list is offered the space, not booked in');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000003') = 4,
  'no credit is taken until she accepts');
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000003'
                  and title = 'A space has opened up!' and body like '%accept it%'),
  'she is asked to accept the space');
select pg_temp.ok((select seats_taken from list_classes(now(), now() + interval '1 day') where session_id = :soon) = 2,
  'the offered space isn''t given to anyone else meanwhile');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003'); select book_class(:soon);
reset role;
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000003') = 3
  and (select status from bookings where member_id = '00000000-0000-0000-0000-000000000003' and session_id = :soon
       and status <> 'cancelled') = 'booked', 'accepting books her in and takes 1 credit');
select pg_temp.ok((select count(*) from bookings where session_id = :soon and status = 'booked') = 2, 'the class never goes over capacity');

-- 6. someone on the list with no credits is offered the space to pay for
select pg_temp.zero('00000000-0000-0000-0000-000000000004');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000005'); select book_class(:soon);  -- 3rd on list
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = :soon and status = 'booked'));
reset role;
select pg_temp.ok(exists (select 1 from seat_holds where member_id = '00000000-0000-0000-0000-000000000004' and session_id = :soon)
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000004' and title = 'A space has opened up!'),
  'a waitlisted member with no credits is offered the space and told');
select pg_temp.ok((select status from bookings where member_id = '00000000-0000-0000-0000-000000000005' and session_id = :soon) = 'waitlist',
  'the next person waits while the space is held');
update seat_holds set expires_at = now() - interval '1 minute' where member_id = '00000000-0000-0000-0000-000000000004';
select release_expired_holds();
select pg_temp.ok(exists (select 1 from seat_holds where member_id = '00000000-0000-0000-0000-000000000005' and session_id = :soon),
  'when the offer runs out, the space is offered to the next person');
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000004'
                  and title = 'Space offered to someone else'), 'and the one who missed it is told');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000005'); select book_class(:soon);
reset role;
select pg_temp.ok((select status from bookings where member_id = '00000000-0000-0000-0000-000000000005' and session_id = :soon
                   and status <> 'cancelled') = 'booked', 'the next person accepts and is booked in');

-- 7. no credits, no booking
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000004');
select pg_temp.ok(pg_temp.err($q$select book_class('11111111-0000-0000-0000-000000000001')$q$) like '%not_enough_credits%',
  'you can''t book with 0 credits');

-- 8. check-in only opens an hour before
select pg_temp.as_user('00000000-0000-0000-0000-000000000006');
select book_class(:far);
select pg_temp.ok(pg_temp.err(format('select check_in(%L)', (select id from bookings where member_id = auth.uid() and status = 'booked'))) like '%checkin_not_open%',
  'check-in isn''t open 3 days before class');

-- 9. admin cancels a class: everyone refunded and told
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok(is_admin(), 'the admin is recognised');
select admin_cancel_class(:far, 'Sorry for the short notice!');
reset role;
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000006') = 4,
  'when she cancels a class, members get their credit back');
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000006' and title = 'Class cancelled'),
  'and they get a "Class cancelled" notification');

-- 10. new billing period: unused credits roll over (they expire on their own)
select grant_period_credits('00000000-0000-0000-0000-000000000006', (select id from tiers where name = 'Silver'));
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000006') = 12,
  'a new Silver month adds 8 to the 4 left over');
select pg_temp.ok((select count(*) from credit_ledger where member_id = '00000000-0000-0000-0000-000000000006') >= 4,
  'every credit change is recorded in the history');

-- 11. raising capacity fills spots from the waiting list
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000007'); select book_class(:soon);  -- waitlist
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
update sessions set capacity = 3 where id = :soon;
reset role;
select pg_temp.ok(exists (select 1 from seat_holds where member_id = '00000000-0000-0000-0000-000000000007' and session_id = :soon),
  'adding a spot to a full class offers it to the next person on the list');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000007'); select book_class(:soon);
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
reset role;

-- 12. timetable generates classes once
select pg_temp.ok((select count(*) from sessions where slot_id is not null) > 0, 'the weekly timetable creates classes');
select pg_temp.ok(generate_sessions(4) = 0, 'running the timetable again doesn''t make duplicates');

-- 13. finished classes become attended
update sessions set starts_at = now() - interval '2 hours' where id = :soon;
select close_finished_classes();
select pg_temp.ok((select count(*) from bookings where session_id = :soon and status = 'attended') = 3,
  'after class, bookings are marked attended');


-- ---------- features ----------
-- 14. confirmations and reminders
select pg_temp.ok(exists (select 1 from notifications where kind = 'confirmation'
                  and member_id = '00000000-0000-0000-0000-000000000001'), 'booking sends a confirmation message');
insert into sessions (id, class_type_id, starts_at, capacity)
values ('11111111-0000-0000-0000-000000000003', (select id from class_types limit 1), now() + interval '30 minutes', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000008');
select book_class('11111111-0000-0000-0000-000000000003');
reset role;
select queue_reminders();
select pg_temp.ok((select count(*) from notifications where kind = 'reminder'
                   and member_id = '00000000-0000-0000-0000-000000000008') = 1, 'a reminder is queued before class');
select queue_reminders();
select pg_temp.ok((select count(*) from notifications where kind = 'reminder'
                   and member_id = '00000000-0000-0000-0000-000000000008') = 1, 'and only one reminder per class');

-- 15. no-shows: with one warning set, the first is a warning, then each costs a credit next month
--     (the studio's own rule, no warnings, is tested at the end)
update settings set noshow_free_strikes = 1, noshow_credit_penalty = 1;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_attendance((select id from bookings where member_id = '00000000-0000-0000-0000-000000000008'
                             and session_id = '11111111-0000-0000-0000-000000000003'), false);
reset role;
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000008') = 0
  and (select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000008') = 1,
  'the first no-show is a strike with no extra penalty');
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000008'
                  and title = 'Missed class' and body like '%warning%'), 'and she is told it''s a warning');
insert into sessions (id, class_type_id, starts_at, capacity)
values ('11111111-0000-0000-0000-00000000000a', (select id from class_types limit 1), now() + interval '20 minutes', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000008');
select book_class('11111111-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*) from strikes) = 1, 'a member can see her own strikes');
select pg_temp.ok(pg_temp.err($q$select admin_remove_strike((select id from strikes limit 1))$q$) like '%not_allowed%',
  'a member can''t remove her own strikes');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_attendance((select id from bookings where member_id = '00000000-0000-0000-0000-000000000008'
                             and session_id = '11111111-0000-0000-0000-00000000000a'), false);
reset role;
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000008') = 1
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000008'
              and title = 'Missed class' and body like '%1 credit will come off next month%'), 'the second no-show takes a credit off next month');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000008') = 2, 'set-up: 2 credits left');
select grant_period_credits('00000000-0000-0000-0000-000000000008', (select id from tiers where name = 'Silver'));
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000008') = 9,
  'next month she gets 7 new credits instead of 8');
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000008') = 0,
  'and the penalty is cleared after it is applied');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_waive_strike_penalty((select id from strikes where member_id = '00000000-0000-0000-0000-000000000008' and penalty > 0));
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000008') = 10
  and (select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000008' and removed_at is null) = 2,
  'Fatima can cancel a penalty already taken: the credit comes back, the strike stays');
select admin_waive_strike_penalty((select id from strikes where member_id = '00000000-0000-0000-0000-000000000008' and penalty > 0));
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000008') = 10,
  'cancelling it twice gives nothing extra');
select admin_remove_strike((select id from strikes where member_id = '00000000-0000-0000-0000-000000000008' and penalty = 0));
reset role;
select pg_temp.ok(_active_strikes('00000000-0000-0000-0000-000000000008') = 1
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000008' and title = 'Missed class removed'),
  'Fatima can remove a strike and the member is told');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_attendance((select id from bookings where member_id = '00000000-0000-0000-0000-000000000008'
                             and session_id = '11111111-0000-0000-0000-00000000000a'), true);
reset role;
select pg_temp.ok(_active_strikes('00000000-0000-0000-0000-000000000008') = 0
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000008') = 10,
  'marking a no-show as attended removes its strike');

-- 16. rescheduling
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000004', (select id from class_types limit 1), now() + interval '4 days', 7),
  ('11111111-0000-0000-0000-000000000005', (select id from class_types limit 1), now() + interval '5 days', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select book_class('11111111-0000-0000-0000-000000000004');
select reschedule_booking((select id from bookings where member_id = auth.uid() and status = 'booked'),
                          '11111111-0000-0000-0000-000000000005');
select pg_temp.ok((select session_id from bookings where member_id = auth.uid() and status = 'booked')
                  = '11111111-0000-0000-0000-000000000005', 'a member can move her booking to another class');
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 3, 'moving early costs no extra credit');

-- 17. private notes
select pg_temp.ok(pg_temp.err($q$insert into member_notes (member_id, body) values (auth.uid(), 'hi')$q$) is not null,
  'members can''t write notes');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
insert into member_notes (member_id, body) values ('00000000-0000-0000-0000-000000000009', 'Knee injury, avoid jumps');
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select pg_temp.ok((select count(*) from member_notes) = 0, 'members can''t see notes about themselves');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok((select count(*) from member_notes) = 1, 'the admin can see her notes');

-- 18. reports
select pg_temp.ok((admin_report(now() - interval '30 days', now() + interval '30 days')->>'bookings')::int > 0,
  'the dashboard report counts bookings');
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select pg_temp.ok(pg_temp.err($q$select admin_report(now(), now())$q$) like '%not_allowed%', 'members can''t see reports');

-- 19. payments from webhooks (run as the server, not a member)
reset role;
select pg_temp.as_user(null);
select pg_temp.zero('00000000-0000-0000-0000-000000000008');
select pg_temp.ok(record_period_payment('stripe:evt_1', '00000000-0000-0000-0000-000000000008',
  (select id from tiers where name = 'Gold'), 'stripe', 'in_1', 9500, 'Gold'), 'a paid invoice is recorded');
select pg_temp.ok(not record_period_payment('stripe:evt_1', '00000000-0000-0000-0000-000000000008',
  (select id from tiers where name = 'Gold'), 'stripe', 'in_1', 9500, 'Gold'), 'the same webhook twice is ignored');
select pg_temp.ok(not record_period_payment('stripe:evt_2', '00000000-0000-0000-0000-000000000008',
  (select id from tiers where name = 'Gold'), 'stripe', 'in_1', 9500, 'Gold'), 'the same invoice from another event is ignored');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000008') = 12
  and (select count(*) from payments where provider_ref = 'in_1') = 1, 'credits are topped up exactly once');
select set_membership_status('00000000-0000-0000-0000-000000000008', 'past_due');
select pg_temp.ok((select membership_status from profiles where id = '00000000-0000-0000-0000-000000000008') = 'past_due'
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000008' and title like 'Payment%'),
  'a failed payment marks the member and tells her');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000008');
select pg_temp.ok(pg_temp.err($q$select record_period_payment('x', auth.uid(), (select id from tiers limit 1), 'stripe', 'in_x', 1, '')$q$)
  like '%permission denied%', 'members can''t record payments for themselves');

-- 20. message queue
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_announce('Hello', 'Everyone');
select pg_temp.ok((select kind from notifications where title = 'Hello') = 'announcement', 'messages to everyone are announcements');
select pg_temp.as_user(null);
select pg_temp.ok((select count(*) from claim_notifications(1000)) > 0 and (select count(*) from claim_notifications(1000)) = 0,
  'each message is handed to the sender only once');

-- ---------- studio rules (Dec 2026) ----------
reset role;
select pg_temp.as_user(null);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000010', 'm10@test.local');
\set m10 '\'00000000-0000-0000-0000-000000000010\''
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000006', (select id from class_types limit 1), now() + interval '3 days', 7),
  ('11111111-0000-0000-0000-000000000007', (select id from class_types limit 1), now() + interval '40 days', 7),
  ('11111111-0000-0000-0000-000000000008', (select id from class_types limit 1), now() + interval '2 days', 1);
\set d3 '\'11111111-0000-0000-0000-000000000006\''
\set d40 '\'11111111-0000-0000-0000-000000000007\''
\set tiny '\'11111111-0000-0000-0000-000000000008\''

-- 21. credits roll over one month, the oldest are used first, then they expire
select grant_period_credits(:m10, (select id from tiers where name = 'Bronze'));
update credit_lots set granted_at = now() - interval '35 days', expires_at = now() + interval '25 days' where member_id = :m10;
select grant_period_credits(:m10, (select id from tiers where name = 'Bronze'));
select pg_temp.ok((select credits from profiles where id = :m10) = 8, 'last month''s unused credits roll over');
select pg_temp.ok((select max(expires_at) from credit_lots where member_id = :m10) between now() + interval '58 days' and now() + interval '63 days',
  'new credits last until the end of the following month');
set role authenticated;
select pg_temp.as_user(:m10);
select book_class(:d3);
select pg_temp.ok((select remaining from credit_lots where member_id = :m10 order by expires_at limit 1) = 3,
  'the credits that expire first are used first');
select book_class(:d40);
select pg_temp.ok((select remaining from credit_lots where member_id = :m10 order by expires_at desc limit 1) = 3,
  'a credit can''t be used for a class after it expires, so a newer one is used');
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = :d3));
select pg_temp.ok((select remaining from credit_lots where member_id = :m10 order by expires_at limit 1) = 4,
  'a refunded credit goes back to the batch it came from');
reset role;
select pg_temp.as_user(null);
update credit_lots set expires_at = now() + interval '1 day' where member_id = :m10 and expires_at < now() + interval '30 days';
select expire_credits();
select pg_temp.ok(exists (select 1 from notifications where member_id = :m10 and title = 'You have unused credits'),
  'members are warned before credits expire');
update credit_lots set expires_at = now() - interval '1 minute' where member_id = :m10 and expires_at < now() + interval '30 days';
select expire_credits();
select pg_temp.ok((select credits from profiles where id = :m10) = 3
  and exists (select 1 from credit_ledger where member_id = :m10 and reason = 'expired' and delta = -4),
  'unused credits expire after the following month');
select _change_credits(:m10, 1, 'admin_adjustment: test');
update credit_lots set expires_at = now() + interval '1 day' where member_id = :m10 and source = 'adjustment';
select pg_temp.zero(:m10);
update credit_lots set remaining = 1 where member_id = :m10 and source = 'adjustment';
update profiles set credits = 1 where id = :m10;
set role authenticated;
select pg_temp.as_user(:m10);
select pg_temp.ok(pg_temp.err($q$select book_class('11111111-0000-0000-0000-000000000006')$q$) like '%credits_expire_before_class%',
  'she is told when her only credit expires before the class');

-- 22. pausing stops credits expiring
reset role;
select pg_temp.as_user(null);
select grant_period_credits('00000000-0000-0000-0000-000000000009', (select id from tiers where name = 'Bronze'));
select _set_paused('00000000-0000-0000-0000-000000000009', true);
select pg_temp.ok((select membership_status from profiles where id = '00000000-0000-0000-0000-000000000009') = 'paused'
  and not exists (select 1 from credit_lots where member_id = '00000000-0000-0000-0000-000000000009' and remaining > 0 and expires_at is not null),
  'pausing freezes the expiry dates');
select expire_credits();
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000009') = 7, 'paused credits don''t expire');
update credit_lots set paused_left = interval '10 days' where member_id = '00000000-0000-0000-0000-000000000009' and paused_left is not null;
select _set_paused('00000000-0000-0000-0000-000000000009', false);
select pg_temp.ok((select membership_status from profiles where id = '00000000-0000-0000-0000-000000000009') = 'active'
  and (select min(expires_at) from credit_lots where member_id = '00000000-0000-0000-0000-000000000009' and remaining > 0)
      between now() + interval '9 days' and now() + interval '11 days',
  'resuming carries on from where the expiry dates stopped');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok(pg_temp.err($q$select admin_update_member('00000000-0000-0000-0000-000000000009', 'member', null, 'paused')$q$) like '%use_pause_button%',
  'pausing goes through the pause button (so the Direct Debit pauses too)');
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select pg_temp.ok(pg_temp.err($q$select _set_paused(auth.uid(), true)$q$) like '%permission denied%', 'members can''t pause themselves');
select pg_temp.ok(pg_temp.err($q$select record_payg_payment('x', auth.uid(), '11111111-0000-0000-0000-000000000008', 'pi_x', 1)$q$) like '%permission denied%',
  'members can''t record card payments for themselves');

-- 23. pay as you go
reset role;
select pg_temp.as_user(null);
select pg_temp.zero(:m10);
select pg_temp.ok((select price_pence from start_payg_hold(:m10, :tiny)) = 1300, 'pay as you go is £13');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select pg_temp.ok((select status from book_class(:tiny)) = 'waitlist', 'the space is held while she pays');
select pg_temp.as_user(:m10);
select pg_temp.ok((select my_hold_until from list_classes(now(), now() + interval '3 days') where session_id = :tiny) is not null,
  'the app can see the space is held for her');
reset role;
select pg_temp.as_user(null);
select pg_temp.ok(record_payg_payment('stripe:evt_p1', :m10, :tiny, 'pi_1', 1300) = 'booked', 'paying books the class');
select pg_temp.ok(record_payg_payment('stripe:evt_p1', :m10, :tiny, 'pi_1', 1300) = 'duplicate', 'a repeated payment webhook is ignored');
select pg_temp.ok((select credits from profiles where id = :m10) = 0
  and (select status from bookings where member_id = :m10 and session_id = :tiny) = 'booked'
  and (select amount_pence from payments where provider_ref = 'pi_1') = 1300,
  'the payment is recorded and the paid credit used');
set role authenticated;
select pg_temp.as_user(:m10);
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = :tiny));
select pg_temp.ok((select credits from profiles where id = :m10) = 1, 'cancelling a paid class early gives a credit back');
reset role;
select pg_temp.ok(exists (select 1 from seat_holds where member_id = '00000000-0000-0000-0000-000000000009' and session_id = :tiny),
  'and the space is offered to the waiting list');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000009'); select book_class(:tiny);
reset role;
-- the class fills while she pays: she keeps the credit and queues
select pg_temp.as_user(null);
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000009', (select id from class_types limit 1), now() + interval '2 days', 1);
select start_payg_hold(:m10, '11111111-0000-0000-0000-000000000009');
update seat_holds set expires_at = now() - interval '1 minute' where member_id = :m10;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000006');
select book_class('11111111-0000-0000-0000-000000000009');
reset role;
select pg_temp.as_user(null);
select record_payg_payment('stripe:evt_p2', :m10, '11111111-0000-0000-0000-000000000009', 'pi_2', 1300) as r \gset
select pg_temp.ok(:'r' = 'waitlist'
  and (select credits from profiles where id = :m10) = 2,
  'if the class filled while paying, she keeps the credit and joins the waiting list');
select pg_temp.ok(pg_temp.err($q$select start_payg_hold('00000000-0000-0000-0000-000000000005', '11111111-0000-0000-0000-000000000009')$q$) like '%class_full%',
  'you can''t start paying for a full class');

-- 24. holiday closures
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000006');
select book_class((select id from sessions where slot_id is not null and not cancelled and starts_at > now() + interval '2 days' order by starts_at limit 1));
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select set_config('test.day', (select (starts_at at time zone 'Europe/London')::date::text from sessions
  where slot_id is not null and not cancelled and starts_at > now() + interval '2 days' order by starts_at limit 1), false);
select pg_temp.ok(admin_add_closure(current_setting('test.day')::date, current_setting('test.day')::date, 'Christmas') > 0,
  'blocking out a day cancels its classes');
reset role;
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000006' and body like '%closed: Christmas%'),
  'members booked that day are told why');
select pg_temp.ok(not exists (select 1 from bookings b join sessions s on s.id = b.session_id
  where b.member_id = '00000000-0000-0000-0000-000000000006' and b.status = 'booked'
    and (s.starts_at at time zone 'Europe/London')::date = current_setting('test.day')::date), 'and their bookings are cancelled with credit back');
select generate_sessions(4);
select pg_temp.ok(not exists (select 1 from sessions where not cancelled and (starts_at at time zone 'Europe/London')::date = current_setting('test.day')::date),
  'the timetable doesn''t add classes on closed days');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_remove_closure((select id from closures where starts_on = current_setting('test.day')::date and reason = 'Christmas'));
select pg_temp.ok(exists (select 1 from sessions where not cancelled and (starts_at at time zone 'Europe/London')::date = current_setting('test.day')::date),
  'removing the closure brings the classes back');

-- 25. venues
select pg_temp.ok((select venue_address from list_classes(now(), now() + interval '7 days') where location = 'Woodford studio' limit 1) like '%IG8%',
  'classes show their venue''s address');

-- 23. the studio's rule: no warnings, every no-show takes 1 credit off next month
reset role;
update settings set noshow_free_strikes = 0, noshow_credit_penalty = 1;
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000007') = 0, 'set-up: no penalty yet');
select _add_strike('00000000-0000-0000-0000-000000000007', null, 'Strength & Conditioning', now() - interval '2 hours');
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000007') = 1
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000007'
              and title = 'Missed class' and body like '%1 credit will come off next month%' and body not like '%strike%'),
  'with no warnings, the very first no-show takes a credit off next month');
select _add_strike('00000000-0000-0000-0000-000000000007', null, 'Strength & Conditioning', now() - interval '1 hour');
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000007') = 2,
  'and every no-show after it does too');

-- 24. spaces per class type: changing it updates the weekly timetable and upcoming classes
select pg_temp.ok((select capacity from class_types where name = 'Boxing & Endurance') = 20
  and (select capacity from class_types where name = 'Strength & Conditioning') = 7, 'Boxing has 20 spaces, Strength & Conditioning 7');
update class_types set capacity = 18 where name = 'Boxing & Endurance';
select pg_temp.ok(not exists (select 1 from timetable_slots ts join class_types ct on ct.id = ts.class_type_id
                              where ct.name = 'Boxing & Endurance' and ts.capacity <> 18)
  and not exists (select 1 from sessions se join class_types ct on ct.id = se.class_type_id
                  where ct.name = 'Boxing & Endurance' and se.starts_at > now() and not se.cancelled and se.capacity <> 18),
  'changing a class type''s spaces updates its weekly slots and upcoming classes');


-- 25. members carried over from Bookwhen
reset role;
insert into member_imports (email, full_name, phone, credits, plan)
values ('newbie@test.local', 'Aisha Rahman', '07700 900123', 3, 'Silver');
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-0000000000aa', 'Newbie@Test.local', '{}');
select pg_temp.ok((select full_name from profiles where id = '00000000-0000-0000-0000-0000000000aa') = 'Aisha Rahman'
  and (select phone from profiles where id = '00000000-0000-0000-0000-0000000000aa') = '07700 900123',
  'an imported member gets her name and phone when she first signs in');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-0000000000aa') = 3
  and exists (select 1 from credit_lots where member_id = '00000000-0000-0000-0000-0000000000aa' and expires_at is not null),
  'and her Bookwhen credits, which expire like any others');
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-0000000000aa'
                          and title = 'Welcome to the Empower Her app' and body like '%3 credits%'), 'and she is told');
select pg_temp.ok((select claimed_by from member_imports where email = 'newbie@test.local') = '00000000-0000-0000-0000-0000000000aa',
  'the import is marked as used, so it can''t be applied twice');
insert into member_imports (email, full_name, credits) values ('m6@test.local', 'Someone Else', 2);
select pg_temp.ok((select full_name from profiles where id = '00000000-0000-0000-0000-000000000006') = 'Member 6'
  and (select claimed_by from member_imports where email = 'm6@test.local') = '00000000-0000-0000-0000-000000000006',
  'importing someone who already signed up applies it straight away, keeping the name she chose');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select pg_temp.ok((select count(*) from member_imports) = 0, 'members can''t see the import list');
reset role;

-- 26. phone notifications for the web app
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select save_web_push('https://push.example/abc', 'key1', 'auth1', 'test');
select pg_temp.ok((select count(*) from web_push_subscriptions) = 1, 'a member can turn on notifications for her phone');
select pg_temp.ok(pg_temp.err($q$insert into web_push_subscriptions (member_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-000000000002', 'https://x', 'a', 'b')$q$) is not null,
  'she can''t add one for someone else');
select pg_temp.ok(pg_temp.err($q$select save_web_push('http://insecure', 'k', 'a')$q$) like '%bad_subscription%', 'only secure push addresses are accepted');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
select pg_temp.ok((select count(*) from web_push_subscriptions) = 0, 'members can''t see each other''s phones');
select save_web_push('https://push.example/abc', 'key2', 'auth2', 'test');
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select pg_temp.ok((select count(*) from web_push_subscriptions) = 0, 'a shared phone goes to whoever turned notifications on last');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
select remove_web_push('https://push.example/abc');
select pg_temp.ok((select count(*) from web_push_subscriptions) = 0, 'she can turn them off again');
reset role;

-- 27. booking terms: late cancellations and rescheduling
reset role;
update settings set late_cancel_free_per_month = 1, late_cancel_credit_penalty = 0, noshow_credit_penalty = 0, noshow_free_strikes = 0;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000020', 'm20@test.local', '{"full_name":"Member 20"}'),
  ('00000000-0000-0000-0000-000000000021', 'm21@test.local', '{"full_name":"Member 21"}');
select _change_credits('00000000-0000-0000-0000-000000000020', 6, 'test');
select _change_credits('00000000-0000-0000-0000-000000000021', 6, 'test');
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-00000000000b', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '5 hours', 7),
  ('11111111-0000-0000-0000-00000000000c', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '6 hours', 7),
  ('11111111-0000-0000-0000-00000000000d', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '7 hours', 7),
  ('11111111-0000-0000-0000-00000000000e', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '2 days', 7),
  ('11111111-0000-0000-0000-00000000000f', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '30 minutes', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000020');
select book_class('11111111-0000-0000-0000-00000000000b');
select book_class('11111111-0000-0000-0000-00000000000c');
select book_class('11111111-0000-0000-0000-00000000000d');
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = '11111111-0000-0000-0000-00000000000b'));
reset role;
select pg_temp.ok((select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000020' and kind = 'late_cancel' and penalty = 0) = 1
  and (select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000020') = 0,
  'the first late cancellation of the month is a strike with nothing extra taken');
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000020'
                  and title = 'Late cancellation' and body like '%your strike for this month, so your credit has been returned%'), 'and she is told');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000020') = 4
  and (select credit_refunded from bookings where member_id = '00000000-0000-0000-0000-000000000020' and session_id = '11111111-0000-0000-0000-00000000000b')
  and (select credit_returned from strikes where member_id = '00000000-0000-0000-0000-000000000020'),
  'and her credit is given back');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000020');
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = '11111111-0000-0000-0000-00000000000c'));
reset role;
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000020') = 0
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000020') = 4
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000020'
              and title = 'Late cancellation' and body like '%credit for that class has been used. Strikes reset%'),
  'the second late cancellation that month loses the class credit, and nothing more');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_remove_strike((select id from strikes where member_id = '00000000-0000-0000-0000-000000000020' and not credit_returned));
reset role;
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000020') = 5
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000020' and title = 'Late cancellation excused'
              and body like '%your credit has been returned%'),
  'Fatima can excuse it: the credit is given back and she is told');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select cancel_booking((select id from bookings where member_id = '00000000-0000-0000-0000-000000000020' and session_id = '11111111-0000-0000-0000-00000000000d'));
reset role;
select pg_temp.ok((select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000020') = 2,
  'when the studio cancels for her late, no strike is recorded');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000021');
select book_class('11111111-0000-0000-0000-00000000000b');
select book_class('11111111-0000-0000-0000-00000000000e');
select pg_temp.ok(pg_temp.err($q$select reschedule_booking((select id from bookings where member_id = auth.uid() and session_id = '11111111-0000-0000-0000-00000000000b'),
  '11111111-0000-0000-0000-00000000000d')$q$) like '%reschedule_too_late%', 'a member can''t move a booking within 24 hours');
select reschedule_booking((select id from bookings where member_id = auth.uid() and session_id = '11111111-0000-0000-0000-00000000000e'),
  '11111111-0000-0000-0000-00000000000c');
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 4
  and exists (select 1 from bookings where member_id = auth.uid() and session_id = '11111111-0000-0000-0000-00000000000c' and status = 'booked'),
  'but can move one booked more than 24 hours ahead, at no cost');
select book_class('11111111-0000-0000-0000-00000000000f');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_attendance((select id from bookings where member_id = '00000000-0000-0000-0000-000000000021' and session_id = '11111111-0000-0000-0000-00000000000f'), false);
reset role;
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000021') = 0
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000021' and title = 'Missed class'
              and body like '%credit for that class has been used.%'),
  'a no-show loses that class''s credit and nothing more');

-- 28. "Informed" on the register: the member told the studio, and the 24-hour rule applies
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000022', 'm22@test.local', '{"full_name":"Member 22"}');
select _change_credits('00000000-0000-0000-0000-000000000022', 6, 'test');
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000010', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '2 days', 7),
  ('11111111-0000-0000-0000-000000000011', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '5 hours', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000022');
select book_class('11111111-0000-0000-0000-000000000010');
select pg_temp.ok(pg_temp.err($q$select admin_mark_informed((select id from bookings where member_id = auth.uid() and session_id = '11111111-0000-0000-0000-000000000010'), true)$q$) like '%not_allowed%',
  'members can''t mark themselves as informed');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_mark_informed((select id from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000010'), true);
reset role;
select pg_temp.ok((select status = 'cancelled' and informed and credit_refunded from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000010')
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000022') = 6
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000022' and title = 'Booking cancelled'),
  'told 24 hours or more ahead: the booking is cancelled, the credit comes back and she is told');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_attendance((select id from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000010'), true);
reset role;
select pg_temp.ok((select status = 'booked' and not informed from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000010')
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000022') = 5,
  'a mistake can be undone: she is booked again and the credit is used again');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000022');
select book_class('11111111-0000-0000-0000-000000000011');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_mark_informed((select id from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000011'), false);
reset role;
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000022') = 5
  and (select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000022' and kind = 'late_cancel' and penalty = 0) = 1
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000022' and title = 'Late cancellation'),
  'told less than 24 hours ahead: a late cancellation (her first this month: a strike, credit back)');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_attendance((select id from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000011'), false);
reset role;
select pg_temp.ok((select status from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000011') = 'no_show'
  and (select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000022' and kind = 'late_cancel') = 0
  and (select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000022' and kind = 'no_show') = 1,
  'switching it to No-show swaps the late cancellation for a no-show');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_mark_informed((select id from bookings where member_id = '00000000-0000-0000-0000-000000000022' and session_id = '11111111-0000-0000-0000-000000000011'), false);
reset role;
select pg_temp.ok((select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000022' and kind = 'no_show') = 0
  and (select count(*) from strikes where member_id = '00000000-0000-0000-0000-000000000022' and kind = 'late_cancel') = 1,
  'and back to Informed swaps it the other way');

-- 29. fixes from the code review
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000023', 'm23@test.local', '{"full_name":"Member 23"}'),
  ('00000000-0000-0000-0000-000000000024', 'm24@test.local', '{"full_name":"Member 24"}');
-- a status she already has: no second message
select set_membership_status('00000000-0000-0000-0000-000000000023', 'cancelled');
select set_membership_status('00000000-0000-0000-0000-000000000023', 'cancelled');
select pg_temp.ok((select count(*) from notifications where member_id = '00000000-0000-0000-0000-000000000023' and title = 'Membership ended') = 1,
  'cancelling twice (app, then GoCardless) only tells her once');
-- a late payment after she cancelled: credits yes, switched back on no
select grant_period_credits('00000000-0000-0000-0000-000000000023', (select id from tiers where name = 'Bronze'), false);
select pg_temp.ok((select membership_status from profiles where id = '00000000-0000-0000-0000-000000000023') = 'cancelled'
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000023') = 4,
  'a payment that clears after cancelling gives the credits but keeps the membership ended');
-- an old checkout page expiring doesn't release a space held for a newer one
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000012', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '3 days', 7);
insert into seat_holds (session_id, member_id, reason, expires_at) values
  ('11111111-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000024', 'payment', now() + interval '40 minutes');
select release_payment_hold('00000000-0000-0000-0000-000000000024', '11111111-0000-0000-0000-000000000012', now() + interval '10 minutes');
select pg_temp.ok(exists (select 1 from seat_holds where member_id = '00000000-0000-0000-0000-000000000024'),
  'an older checkout expiring keeps the space held for her newer one');
select release_payment_hold('00000000-0000-0000-0000-000000000024', '11111111-0000-0000-0000-000000000012', now() + interval '40 minutes');
select pg_temp.ok(not exists (select 1 from seat_holds where member_id = '00000000-0000-0000-0000-000000000024'),
  'the checkout the space was held for expiring releases it');
-- messages are claimed, not marked sent, so a crash doesn't lose them
update notifications set sent_at = now() where sent_at is null;
select _notify('00000000-0000-0000-0000-000000000024', 'Test', 'Lease test');
select count(*) from claim_notifications(25);
select pg_temp.ok((select sent_at is null and claimed_at is not null from notifications where member_id = '00000000-0000-0000-0000-000000000024' and title = 'Test'),
  'claimed messages aren''t marked sent until they go out');
select pg_temp.ok((select count(*) from claim_notifications(25)) = 0, 'and aren''t claimed twice while being sent');
update notifications set claimed_at = now() - interval '11 minutes' where title = 'Test';
select pg_temp.ok((select count(*) from claim_notifications(25)) = 1, 'if sending stopped partway, they''re picked up again');
-- a shared phone: the token moves to whoever signed in last
update profiles set expo_push_token = 'ExponentPushToken[shared]' where id = '00000000-0000-0000-0000-000000000023';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000024');
select save_expo_push_token('ExponentPushToken[shared]');
reset role;
select pg_temp.ok((select expo_push_token from profiles where id = '00000000-0000-0000-0000-000000000023') is null
  and (select expo_push_token from profiles where id = '00000000-0000-0000-0000-000000000024') = 'ExponentPushToken[shared]',
  'a phone''s notifications go only to the member signed in on it now');

-- 30. reminders, milestones and members who haven't been in
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000025', 'm25@test.local', '{"full_name":"Member 25"}'),
  ('00000000-0000-0000-0000-000000000026', 'm26@test.local', '{"full_name":"Member 26"}');
select _change_credits('00000000-0000-0000-0000-000000000025', 4, 'test');
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000013', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '40 hours', 7);
insert into bookings (session_id, member_id, status, credits_spent, created_at) values
  ('11111111-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000025', 'booked', 1, now() - interval '3 days');
select queue_reminders();
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000025' and kind = 'upcoming'
                  and title = 'Upcoming class' and body like '%Cancel at least 24 hours before%'),
  'two days before class she gets an "Upcoming class" reminder');
select queue_reminders();
select pg_temp.ok((select count(*) from notifications where member_id = '00000000-0000-0000-0000-000000000025' and kind = 'upcoming') = 1,
  'only once');
-- milestones
insert into sessions (id, class_type_id, starts_at, capacity)
select ('22222222-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, (select id from class_types where name = 'Strength & Conditioning'),
       now() - make_interval(days => 30 + i), 7 from generate_series(1, 25) i;
insert into bookings (session_id, member_id, status, credits_spent)
select ('22222222-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, '00000000-0000-0000-0000-000000000026', 'booked', 1 from generate_series(1, 25) i;
update bookings set status = 'attended' where member_id = '00000000-0000-0000-0000-000000000026';
select pg_temp.ok(exists (select 1 from member_milestones where member_id = '00000000-0000-0000-0000-000000000026' and classes = 25)
  and (select count(*) from notifications where member_id = '00000000-0000-0000-0000-000000000026' and title = '25 classes!') = 1,
  'her 25th class is celebrated, once');
-- members who haven't been in
update profiles set membership_status = 'active' where id = '00000000-0000-0000-0000-000000000026';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok(exists (select 1 from admin_inactive_members(21) where id = '00000000-0000-0000-0000-000000000026')
  and not exists (select 1 from admin_inactive_members(14) where id = '00000000-0000-0000-0000-000000000025'),
  'Fatima sees members who haven''t been in for 3 weeks (not ones with a class booked)');
select pg_temp.ok((select count(*) from admin_class_occupancy(now() - interval '60 days', now() + interval '60 days')) > 0,
  'and how full each regular class is');
select pg_temp.as_user('00000000-0000-0000-0000-000000000026');
select pg_temp.ok(pg_temp.err('select * from admin_inactive_members(14)') like '%not_allowed%', 'members can''t see that list');
reset role;
select nudge_inactive();
select nudge_inactive();
select pg_temp.ok((select count(*) from notifications where member_id = '00000000-0000-0000-0000-000000000026' and title = 'We haven''t seen you in a while!') = 1,
  'after 14 days she gets "We haven''t seen you in a while!", once');

-- 31. second code review
reset role;
select pg_temp.ok((select excuse_refunded from strikes where member_id = '00000000-0000-0000-0000-000000000020' and removed_at is not null),
  'an excused late cancellation records that the credit was given back');
-- two classes marked attended together still celebrate the 25th
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000027', 'm27@test.local', '{"full_name":"Member 27"}');
insert into sessions (id, class_type_id, starts_at, capacity)
select ('33333333-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, (select id from class_types where name = 'Strength & Conditioning'),
       now() - make_interval(days => 40 + i), 7 from generate_series(1, 26) i;
insert into bookings (session_id, member_id, status, credits_spent)
select ('33333333-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, '00000000-0000-0000-0000-000000000027', case when i <= 24 then 'attended' else 'booked' end, 1
  from generate_series(1, 26) i;
update bookings set status = 'attended' where member_id = '00000000-0000-0000-0000-000000000027' and status = 'booked';
select pg_temp.ok(exists (select 1 from member_milestones where member_id = '00000000-0000-0000-0000-000000000027' and classes = 25)
  and (select count(*) from notifications where member_id = '00000000-0000-0000-0000-000000000027' and title = '25 classes!') = 1,
  'two classes finishing together don''t skip the 25th milestone');

-- 32. calendar sync link
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000025');
select pg_temp.ok((select my_calendar_token()) = (select my_calendar_token()) and (select my_calendar_token()) is not null,
  'each member gets one private calendar link, and it stays the same');
select pg_temp.as_user('00000000-0000-0000-0000-000000000026');
select my_calendar_token();
reset role;
select pg_temp.ok((select calendar_token from profiles where id = '00000000-0000-0000-0000-000000000026')
                  <> (select calendar_token from profiles where id = '00000000-0000-0000-0000-000000000025'),
  'and it''s different for every member');

-- 33. review prompt and bring a friend
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000028', 'm28@test.local', '{"full_name":"Amira Khan"}'),
  ('00000000-0000-0000-0000-000000000029', 'm29@test.local', '{"full_name":"Sara Ali"}'),
  ('00000000-0000-0000-0000-000000000030', 'm30@test.local', '{"full_name":"Old Member"}');
update profiles set created_at = now() - interval '30 days' where id = '00000000-0000-0000-0000-000000000030';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000028');
select set_config('test.code', my_referral_code(), false);
select pg_temp.ok(current_setting('test.code') like 'AMIRA%' and length(current_setting('test.code')) = 9
  and my_referral_code() = current_setting('test.code'), 'each member gets one share code, e.g. AMIRA7K2Q');
select pg_temp.ok(claim_referral(current_setting('test.code')) = 'own_code', 'she can''t use her own code');
select pg_temp.as_user('00000000-0000-0000-0000-000000000030');
select pg_temp.ok(claim_referral(current_setting('test.code')) = 'not_new', 'an existing member can''t claim a friend''s code');
select pg_temp.as_user('00000000-0000-0000-0000-000000000029');
select set_config('test.claim', claim_referral(lower(current_setting('test.code'))), false);
select pg_temp.ok(current_setting('test.claim') = 'ok', 'a new friend can use the code: ' || current_setting('test.claim'));
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 1, 'a new friend gets her first class free: ' || (select credits from profiles where id = auth.uid()));
select pg_temp.ok(claim_referral(current_setting('test.code')) = 'already_referred', 'only once');
reset role;
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000029' and title = 'Your first class is on us!'),
  'and she''s told');
select record_period_payment('test:ref1', '00000000-0000-0000-0000-000000000029', (select id from tiers where name = 'Bronze'), 'gocardless', 'PMref1', 4600, 'Bronze membership');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000029') = 1 + 4 + 1
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000028') = 1
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000028' and title like 'Your friend joined!%'),
  'when the friend''s first monthly payment goes through, they both get a free class');
select record_period_payment('test:ref2', '00000000-0000-0000-0000-000000000029', (select id from tiers where name = 'Bronze'), 'gocardless', 'PMref2', 4600, 'Bronze membership');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000028') = 1, 'the reward is only given once');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000028');
select pg_temp.ok((select joined = 1 and rewarded = 1 from my_referrals()), 'she can see her friend joined');
select review_prompt_done();
reset role;
select pg_temp.ok((select review_prompt_done_at is not null from profiles where id = '00000000-0000-0000-0000-000000000028'),
  'closing the review card remembers it');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
update settings set google_review_url = 'https://g.page/r/test/review' where id = true;
select pg_temp.ok((select google_review_url from settings) = 'https://g.page/r/test/review', 'the studio can save its Google review link');
select pg_temp.as_user('00000000-0000-0000-0000-000000000029');
update settings set google_review_url = 'https://evil.example' where id = true;
reset role;
select pg_temp.ok((select google_review_url from settings) = 'https://g.page/r/test/review', 'members can''t change it');

-- 34. unread messages badge
reset role;
update profiles set messages_seen_at = now() - interval '1 minute' where id = '00000000-0000-0000-0000-000000000030';
select _notify('00000000-0000-0000-0000-000000000030', 'Hello', 'A new message');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000030');
select pg_temp.ok(my_unread_count() >= 1, 'a new message shows as unread');
select mark_messages_seen();
select pg_temp.ok(my_unread_count() = 0, 'opening Messages clears it');
reset role;

-- 35. launch countdown: booking opens at a set time (admins can always book)
reset role;
update settings set bookings_open_at = now() + interval '3 days';
select _change_credits('00000000-0000-0000-0000-000000000000', 2, 'test');
select _change_credits('00000000-0000-0000-0000-000000000029', 2, 'test');
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000014', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '5 days', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000029');
select pg_temp.ok(pg_temp.err($q$select book_class('11111111-0000-0000-0000-000000000014')$q$) like '%bookings_not_open%',
  'before launch, members can''t book yet');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok((select status from book_class('11111111-0000-0000-0000-000000000014')) = 'booked', 'but the studio can');
reset role;
select pg_temp.ok(pg_temp.err($q$select start_payg_hold('00000000-0000-0000-0000-000000000029', '11111111-0000-0000-0000-000000000014')$q$) like '%bookings_not_open%',
  'and nobody can start paying for a class before launch');
update settings set bookings_open_at = now() - interval '1 minute';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000029');
select pg_temp.ok((select status from book_class('11111111-0000-0000-0000-000000000014')) = 'booked', 'once it opens, members can book');
reset role;
update settings set bookings_open_at = null;
update settings set bookings_open_at = '2030-01-01 00:00:00+00';
set role anon;
select pg_temp.ok(bookings_open_at() = '2030-01-01 00:00:00+00', 'the sign-in screen can read the opening time');
reset role;
update settings set bookings_open_at = null;

-- 36. plan a month
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok((admin_publish_month('2030-03-01 00:00+00', '2030-04-01 00:00+00', jsonb_build_array(
    jsonb_build_object('at', '2030-03-04 09:00+00', 'class_type_id', (select id from class_types where name = 'Strength & Conditioning')),
    jsonb_build_object('at', '2030-03-05 12:00+00', 'class_type_id', (select id from class_types where name = 'Boxing & Endurance')),
    jsonb_build_object('at', '2030-03-06 19:30+00', 'class_type_id', (select id from class_types where name = 'Strength & Conditioning'))
  )))->>'added' = '3', 'publishing a month adds its classes');
select pg_temp.ok((select capacity from sessions where starts_at = '2030-03-05 12:00+00') = (select capacity from class_types where name = 'Boxing & Endurance'),
  'with each class type''s usual size');
reset role;
insert into bookings (session_id, member_id, status, credits_spent)
values ((select id from sessions where starts_at = '2030-03-04 09:00+00'), '00000000-0000-0000-0000-000000000029', 'booked', 1);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000029');
select pg_temp.ok(pg_temp.err($q$select admin_publish_month('2030-03-01 00:00+00', '2030-04-01 00:00+00', '[]'::jsonb)$q$) like '%not_allowed%',
  'members can''t change the timetable');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select set_config('test.pub', admin_publish_month('2030-03-01 00:00+00', '2030-04-01 00:00+00', jsonb_build_array(
    jsonb_build_object('at', '2030-03-05 12:00+00', 'class_type_id', (select id from class_types where name = 'Boxing & Endurance'))
  ))::text, false);
reset role;
select pg_temp.ok(current_setting('test.pub')::jsonb = '{"added":0,"removed":1,"cancelled":1}'::jsonb,
  'taking classes off: an empty one is removed, a booked one is cancelled: ' || current_setting('test.pub'));
select pg_temp.ok((select cancelled from sessions where starts_at = '2030-03-04 09:00+00')
  and (select credit_refunded from bookings where member_id = '00000000-0000-0000-0000-000000000029'
       and session_id = (select id from sessions where starts_at = '2030-03-04 09:00+00')),
  'and whoever was booked gets her credit back');

-- 37. book several classes in one go
reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000031', 'm31@test.local', '{"full_name":"Member 31"}');
select _change_credits('00000000-0000-0000-0000-000000000031', 2, 'test');
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('11111111-0000-0000-0000-000000000015', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '2 days', 7),
  ('11111111-0000-0000-0000-000000000016', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '3 days', 7),
  ('11111111-0000-0000-0000-000000000017', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '4 days', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000031');
create temp table r31 as select * from book_classes(array['11111111-0000-0000-0000-000000000017', '11111111-0000-0000-0000-000000000015', '11111111-0000-0000-0000-000000000016']::uuid[]);
reset role;
select pg_temp.ok((select count(*) from r31 where result = 'booked') = 2
  and (select result from r31 where session_id = '11111111-0000-0000-0000-000000000017') like '%not_enough_credits%',
  'booking 3 classes with 2 credits books the first two and says why the third couldn''t be');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000031') = 0, 'and uses 2 credits');
update settings set bookings_open_at = now() + interval '1 day';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000031');
select pg_temp.ok(pg_temp.err($q$select * from book_classes(array['11111111-0000-0000-0000-000000000017']::uuid[])$q$) like '%bookings_not_open%',
  'not before booking opens');
reset role;
update settings set bookings_open_at = null;

-- 38. Empower Me: workouts, personal bests, privacy
do $$ begin if exists (select 1 from information_schema.columns where table_name = 'settings' and column_name = 'progress_enabled') then
  execute 'update settings set progress_enabled = false'; end if; end $$;
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000032', 'm32@test.local', '{"full_name":"Lifter One"}'),
  ('00000000-0000-0000-0000-000000000033', 'm33@test.local', '{"full_name":"Not Booked"}');
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('44444444-0000-0000-0000-000000000001', (select id from class_types where name = 'Strength & Conditioning'), now() - interval '9 days', 7),
  ('44444444-0000-0000-0000-000000000002', (select id from class_types where name = 'Strength & Conditioning'), now() - interval '2 days', 7);
insert into bookings (session_id, member_id, status, credits_spent) values
  ('44444444-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000032', 'attended', 1),
  ('44444444-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000032', 'attended', 1);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_save_workout('44444444-0000-0000-0000-000000000001', 'Lower body day', '[{"name":"Deadlift","target":"3 x 8","measure":"weight"},{"name":"Goblet squat","target":"3 x 10","measure":"weight"},{"name":"Plank","measure":"time"}]'::jsonb);
-- (its own classes far ahead, so real workouts in the live data can't get in the way)
reset role;
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('44444444-0000-0000-0000-0000000000c1', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '900 days', 7),
  ('44444444-0000-0000-0000-0000000000c2', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '907 days', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_save_workout('44444444-0000-0000-0000-0000000000c1', '', '[{"name":"Deadlift","measure":"weight"}]'::jsonb);
select set_config('test.copy', admin_last_workout('44444444-0000-0000-0000-0000000000c2')::text, false);
select pg_temp.ok(current_setting('test.copy') = '44444444-0000-0000-0000-0000000000c1', 'Fatima can copy the last workout of the same class');
select admin_save_workout('44444444-0000-0000-0000-000000000002', '', '[{"name":"deadlift ","target":"3 x 8","measure":"weight"},{"name":"Goblet Squat","measure":"weight"},{"name":"Chest press","measure":"weight"}]'::jsonb);
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select pg_temp.ok((select count(*) from workout_exercises where session_id = '44444444-0000-0000-0000-000000000001') = 0,
  'members can''t see workouts until Fatima switches Empower Me on');
reset role;
update settings set progress_enabled = true;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select pg_temp.ok((select count(*) from workout_exercises where session_id = '44444444-0000-0000-0000-000000000001') = 3,
  'once it''s on, everyone who came sees the class workout');
create temp table first_log as select * from log_workout('44444444-0000-0000-0000-000000000001', (select jsonb_agg(jsonb_build_object('exercise_id', id, 'value',
  case name when 'Deadlift' then '40' when 'Goblet squat' then '16' else '45' end, 'reps', '8')) from workout_exercises where session_id = '44444444-0000-0000-0000-000000000001'));
select pg_temp.ok((select count(*) from first_log where is_pb) = 0, 'a first entry is a starting point, not a PB');
create temp table second_log as select * from log_workout('44444444-0000-0000-0000-000000000002', (select jsonb_agg(jsonb_build_object('exercise_id', id, 'value',
  case name when 'deadlift' then '45' when 'Goblet Squat' then '20' else '10' end)) from workout_exercises where session_id = '44444444-0000-0000-0000-000000000002'));
select pg_temp.ok((select count(*) from second_log where is_pb) = 2
  and (select previous_best from second_log where exercise_name = 'deadlift') = 40,
  'beating her best in any class (same exercise, any spelling) is a PB: Deadlift 40 → 45, Goblet squat 16 → 20');
select pg_temp.ok(exists (select 1 from notifications where member_id = auth.uid() and kind = 'pb' and title = '2 new personal bests!'),
  'and it''s noted in her Messages');
select pg_temp.ok((select best from my_progress() where exercise_key = 'deadlift') = 45
  and (select times from my_progress() where exercise_key = 'deadlift') = 2, 'her progress shows her best and history');
select pg_temp.as_user('00000000-0000-0000-0000-000000000033');
select pg_temp.ok(pg_temp.err($q$select * from log_workout('44444444-0000-0000-0000-000000000001', '[]'::jsonb)$q$) like '%not_allowed%',
  'someone who wasn''t booked can''t record against that class');
select pg_temp.ok((select count(*) from exercise_logs where member_id = '00000000-0000-0000-0000-000000000032') = 0,
  'and other members can''t see her numbers');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok((select count(*) from exercise_logs where member_id = '00000000-0000-0000-0000-000000000032') = 0,
  'Fatima can''t see them either, unless she shares');
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select set_share_progress(true);
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok((select count(*) from exercise_logs where member_id = '00000000-0000-0000-0000-000000000032') = 6,
  'once she shares, her coach can see her progress');
select pg_temp.ok(pg_temp.err($q$select admin_save_workout('44444444-0000-0000-0000-000000000002', '', '[]'::jsonb)$q$) like '%exercise_has_logs%',
  'Fatima can''t delete an exercise someone has already recorded');
reset role;
update settings set progress_enabled = false;

-- 39. Empower Me: the log screen, the Home prompt, history
reset role;
update settings set progress_enabled = true;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select pg_temp.ok((select previous_best from my_workout('44444444-0000-0000-0000-000000000002') where name = 'deadlift') = 40
  and (select value from my_workout('44444444-0000-0000-0000-000000000002') where name = 'deadlift') = 45,
  'the log screen shows her number and her best before that class');
select pg_temp.ok((select count(*) from my_workout_to_log()) = 0, 'no Home prompt once she has recorded her recent class');
select pg_temp.ok((select count(*) from progress_history()) = 6, 'her history has every number she recorded');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok((select count(*) from progress_history('00000000-0000-0000-0000-000000000032')) = 6, 'Fatima sees it when shared');
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select set_share_progress(false);
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select pg_temp.ok(pg_temp.err($q$select * from progress_history('00000000-0000-0000-0000-000000000032')$q$) like '%not_allowed%', 'and not once she stops sharing');
reset role;
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('44444444-0000-0000-0000-000000000003', (select id from class_types where name = 'Strength & Conditioning'), now() - interval '3 hours', 7);
insert into bookings (session_id, member_id, status, credits_spent) values ('44444444-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000032', 'booked', 1);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_save_workout('44444444-0000-0000-0000-000000000003', '', '[{"name":"Deadlift","measure":"weight"}]'::jsonb);
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select pg_temp.ok((select session_id from my_workout_to_log()) = '44444444-0000-0000-0000-000000000003', 'after a class with a workout, Home asks her to log it');
reset role;
update settings set progress_enabled = false;

-- 40. Empower Me stage 2: scanning, member-added workouts, milestones
reset role;
update settings set progress_enabled = true;
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('44444444-0000-0000-0000-000000000004', (select id from class_types where name = 'Boxing & Endurance'), now() - interval '2 hours', 20);
insert into bookings (session_id, member_id, status, credits_spent) values ('44444444-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000032', 'booked', 1);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000033');
select pg_temp.ok(pg_temp.err($q$select start_workout_scan('44444444-0000-0000-0000-000000000004')$q$) like '%not_allowed%', 'someone who wasn''t in the class can''t scan its board');
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select start_workout_scan('44444444-0000-0000-0000-000000000004');
select admin_save_workout('44444444-0000-0000-0000-000000000004', 'From the board', '[{"name":"Burpees","measure":"reps"},{"name":"Pad rounds","measure":"time","lower_is_better":false}]'::jsonb);
select pg_temp.ok((select count(*) from workout_exercises where session_id = '44444444-0000-0000-0000-000000000004') = 2
  and (select created_by from class_workouts where session_id = '44444444-0000-0000-0000-000000000004') = '00000000-0000-0000-0000-000000000032',
  'a member who was there can add the workout when Fatima hasn''t');
select pg_temp.ok(pg_temp.err($q$select admin_save_workout('44444444-0000-0000-0000-000000000004', '', '[{"name":"Something else"}]'::jsonb)$q$) like '%not_allowed%'
  and pg_temp.err($q$select start_workout_scan('44444444-0000-0000-0000-000000000004')$q$) like '%not_allowed%',
  'but once there is one, only Fatima can change it');
reset role;
insert into workout_scans (member_id, session_id) select '00000000-0000-0000-0000-000000000032', null from generate_series(1, 5);
delete from workout_exercises where session_id = '44444444-0000-0000-0000-000000000004';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select pg_temp.ok(pg_temp.err($q$select start_workout_scan('44444444-0000-0000-0000-000000000004')$q$) like '%too_many_scans%', 'members can scan 5 boards a day');
reset role;
delete from notifications where member_id = '00000000-0000-0000-0000-000000000032' and kind = 'workout_milestone';
delete from exercise_logs where member_id = '00000000-0000-0000-0000-000000000032';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select count(*) from log_workout('44444444-0000-0000-0000-000000000001', (select jsonb_agg(jsonb_build_object('exercise_id', id, 'value', '10')) from workout_exercises where session_id = '44444444-0000-0000-0000-000000000001'));
select pg_temp.ok((select count(*) from notifications where member_id = auth.uid() and kind = 'workout_milestone') = 1
  and (select title from notifications where member_id = auth.uid() and kind = 'workout_milestone') = 'Your first workout logged!',
  'her first logged workout gets one milestone message, not one per exercise');
reset role;
update settings set progress_enabled = false;

-- 41. Empower Me early access and own records
reset role;
update settings set progress_enabled = false;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000033');
select pg_temp.ok(pg_temp.err($q$select * from add_own_record('Deadlift', 'weight', false, 50)$q$) like '%not_allowed%', 'with Empower Me off, members can''t add records');
select pg_temp.ok(pg_temp.err($q$select admin_set_progress_access('00000000-0000-0000-0000-000000000033', true)$q$) like '%not_allowed%', 'members can''t give themselves early access');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_progress_access('00000000-0000-0000-0000-000000000033', true);
select pg_temp.as_user('00000000-0000-0000-0000-000000000033');
create temp table own1 as select * from add_own_record('Deadlift', 'weight', false, 50, 8, 3, null);
create temp table own2 as select * from add_own_record(' deadlift', 'weight', false, 55, null, null, ((now() at time zone 'Europe/London')::date - 1));
select pg_temp.ok((select not is_pb from own1) and (select is_pb and previous_best = 50 from own2), 'with early access she can add her own records, and beating one is a PB');
select pg_temp.ok((select count(*) from progress_history() where class_name = 'Own record') = 2, 'they show in her history as own records');
select pg_temp.ok(pg_temp.err($q$select * from add_own_record('Deadlift', 'weight', false, 50, null, null, ((now() at time zone 'Europe/London')::date + 2))$q$) like '%check_record%', 'not in the future');
select pg_temp.ok(not exists (select 1 from notifications where member_id = auth.uid() and kind = 'workout_milestone'), 'own records aren''t class milestones');
select delete_own_record((select id from exercise_logs where member_id = auth.uid() order by value desc limit 1));
select pg_temp.ok((select count(*) from exercise_logs where member_id = auth.uid()) = 1, 'she can delete one of her own records');
select pg_temp.as_user('00000000-0000-0000-0000-000000000032');
select pg_temp.ok(pg_temp.err($q$select * from add_own_record('Deadlift', 'weight', false, 50)$q$) like '%not_allowed%', 'everyone else still can''t');
reset role;

-- 42. daily summary for the studio admin
reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000042', 'm42@test.local', '{"full_name":"Summary Member"}');
update profiles set created_at = now() - interval '1 day' where id = '00000000-0000-0000-0000-000000000042';
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('44444444-0000-0000-0000-000000000042', (select id from class_types where name = 'Boxing & Endurance'), ((now() at time zone 'Europe/London')::date + time '19:30') at time zone 'Europe/London', 20);
insert into bookings (session_id, member_id, status, credits_spent, created_at) values
  ('44444444-0000-0000-0000-000000000042', '00000000-0000-0000-0000-000000000042', 'booked', 1, now() - interval '1 day');
update profiles set gocardless_subscription_id = 'SB_TEST42' where id = '00000000-0000-0000-0000-000000000042';
update profiles set dd_linked_at = now() - interval '1 day' where id = '00000000-0000-0000-0000-000000000042';
select pg_temp.ok(
  (select count(*) from jsonb_array_elements(_daily_summary((now() at time zone 'Europe/London')::date)->'booked') e where e->>'who' = 'Summary Member') = 1
  and (select count(*) from jsonb_array_elements(_daily_summary((now() at time zone 'Europe/London')::date)->'new_members') e where e->>'who' = 'Summary Member') = 1
  and (select count(*) from jsonb_array_elements(_daily_summary((now() at time zone 'Europe/London')::date)->'new_dd') e where e->>'who' = 'Summary Member') = 1
  and exists (select 1 from jsonb_array_elements(_daily_summary((now() at time zone 'Europe/London')::date)->'today') e where e->>'at' = '19:30' and (e->>'booked')::int >= 1),
  'the daily summary lists yesterday''s booking, new member and Direct Debit, and today''s class');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000042');
select pg_temp.ok(pg_temp.err($q$select _daily_summary(current_date)$q$) like '%permission denied%', 'members can''t read the summary');
reset role;

-- 43. starting credits at launch: her share now, next month's in advance; given once, with a message
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000043', 'm43@test.local', '{"full_name":"Starter"}'),
  ('00000000-0000-0000-0000-000000000044', 'm44@test.local', '{"full_name":"Ahead"}'),
  ('00000000-0000-0000-0000-000000000045', 'm45@test.local', '{"full_name":"Newbie"}');
select set_config('test.next', ((now() at time zone 'Europe/London') + interval '20 days')::date::text, false);
select pg_temp.ok(_grant_starting_credits('00000000-0000-0000-0000-000000000043', 13, 8, current_setting('test.next')::date), 'starting credits are given');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000043') = 5,
  'her share is usable now (her balance shows 5)');
select pg_temp.ok(_usable_credits('00000000-0000-0000-0000-000000000043', now() + interval '10 days') = 5
  and _usable_credits('00000000-0000-0000-0000-000000000043', now() + interval '25 days') = 13,
  'next month''s 8 can only be used for classes from her payment date');
select pg_temp.ok((select count(*) from credit_lots where member_id = '00000000-0000-0000-0000-000000000043' and source = 'membership') = 2
  and (select expires_at from credit_lots where member_id = '00000000-0000-0000-0000-000000000043' and usable_from is not null)
      >= (select usable_from from credit_lots where member_id = '00000000-0000-0000-0000-000000000043' and usable_from is not null) + interval '2 months',
  'both are membership credits, and next month''s still roll over a month');
select pg_temp.ok(not _grant_starting_credits('00000000-0000-0000-0000-000000000043', 13, 8, current_setting('test.next')::date)
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000043') = 5, 'and never twice');
select pg_temp.ok((select body from notifications where member_id = '00000000-0000-0000-0000-000000000043' and title = 'Your credits are in')
  like 'We''ve added 5 credits to use now, until your payment on %, and next month''s 8 credits in advance, for classes from %', 'she gets a message saying how many, and when');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000043');
select pg_temp.ok(pg_temp.err($q$select _grant_starting_credits(auth.uid(), 50, 8, '2027-01-15')$q$) like '%permission denied%', 'members can''t give themselves starting credits');

-- 44. next month's credits: not for this month's classes, unless the studio turns on Holiday Mode
reset role;
select _grant_starting_credits('00000000-0000-0000-0000-000000000044', 8, 8, current_setting('test.next')::date);
insert into sessions (id, class_type_id, starts_at, capacity) values
  ('44444444-0000-0000-0000-0000000000d1', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '10 days', 7),
  ('44444444-0000-0000-0000-0000000000d2', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '25 days', 7),
  ('44444444-0000-0000-0000-0000000000d3', (select id from class_types where name = 'Strength & Conditioning'), now() + interval '11 days', 7);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000044');
select pg_temp.ok(pg_temp.err($q$select book_class('44444444-0000-0000-0000-0000000000d1')$q$) like '%credits_next_month%',
  'she can''t use next month''s credits for a class this month');
select book_class('44444444-0000-0000-0000-0000000000d2');
select pg_temp.ok(exists (select 1 from bookings where member_id = auth.uid() and session_id = '44444444-0000-0000-0000-0000000000d2' and status = 'booked'),
  'but she can book next month''s classes with them now');
select pg_temp.ok(pg_temp.err($q$select admin_set_holiday_mode(auth.uid(), true)$q$) like '%not_allowed%', 'members can''t turn on Holiday Mode themselves');
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_holiday_mode('00000000-0000-0000-0000-000000000044', true);
select pg_temp.as_user('00000000-0000-0000-0000-000000000044');
select book_class('44444444-0000-0000-0000-0000000000d3');
select pg_temp.ok(exists (select 1 from bookings where member_id = auth.uid() and session_id = '44444444-0000-0000-0000-0000000000d3' and status = 'booked'),
  'with Holiday Mode she can use them this month');
reset role;
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000044') = 6
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000044' and title = 'Holiday Mode is on'),
  'and what she used comes off next month (6 left), and she''s told');
select grant_period_credits('00000000-0000-0000-0000-000000000044', (select id from tiers where active order by monthly_credits limit 1));
select pg_temp.ok((select usable_from from credit_lots where member_id = '00000000-0000-0000-0000-000000000044' order by granted_at desc, usable_from desc limit 1)
  = (select min(usable_from) from credit_lots where member_id = '00000000-0000-0000-0000-000000000044') + interval '1 month',
  'her next payment''s credits are for the month after (she stays a month ahead)');
select grant_period_credits('00000000-0000-0000-0000-000000000045', (select id from tiers where active order by monthly_credits limit 1));
select pg_temp.ok((select usable_from from credit_lots where member_id = '00000000-0000-0000-0000-000000000045') is null
  and (select credits from profiles where id = '00000000-0000-0000-0000-000000000045') > 0, 'a new member''s first credits are usable straight away');

-- 45. one month's notice: her final Direct Debit pays for the month of credits she already has
reset role;
update profiles set cancel_requested_at = now(), final_payment_date = current_date + 10 where id in ('00000000-0000-0000-0000-000000000044', '00000000-0000-0000-0000-000000000045');
select set_config('test.c44', (select sum(remaining) from credit_lots where member_id = '00000000-0000-0000-0000-000000000044')::text, false);
select pg_temp.ok(record_period_payment('ev-final-44', '00000000-0000-0000-0000-000000000044', (select id from tiers where active order by monthly_credits limit 1), 'gocardless', 'PM-final-44', 3000, 'final'),
  'her final payment is recorded');
select pg_temp.ok((select sum(remaining) from credit_lots where member_id = '00000000-0000-0000-0000-000000000044')::text = current_setting('test.c44')
  and exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000044' and title = 'Final payment received'),
  'a month ahead: no extra credits (it pays for the ones she has), and she''s told');
select set_config('test.c45', (select coalesce(sum(remaining), 0) from credit_lots where member_id = '00000000-0000-0000-0000-000000000045')::text, false);
select record_period_payment('ev-final-45', '00000000-0000-0000-0000-000000000045', (select id from tiers where active order by monthly_credits limit 1), 'gocardless', 'PM-final-45', 3000, 'final');
select pg_temp.ok((select sum(remaining) from credit_lots where member_id = '00000000-0000-0000-0000-000000000045') > current_setting('test.c45')::int,
  'not a month ahead: her final payment gives this month''s credits as usual');
