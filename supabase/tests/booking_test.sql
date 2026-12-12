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

create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

-- people: an admin and eight members
insert into auth.users (id, email, raw_user_meta_data)
select ('00000000-0000-0000-0000-00000000000' || i)::uuid, 'm' || i || '@test.local', jsonb_build_object('full_name', 'Member ' || i)
from generate_series(0, 9) i;
update profiles set role = 'admin' where id = '00000000-0000-0000-0000-000000000000';

select pg_temp.ok((select count(*) from profiles) = 10, 'a profile is created for every sign-up');

-- everyone gets Bronze credits (4) through the billing path
select grant_period_credits(id, (select id from tiers where name = 'Bronze'))
from profiles where role = 'member';
select pg_temp.ok((select bool_and(credits = 4 and membership_status = 'active') from profiles where role = 'member'),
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

-- 5. late cancel (class in 3 hours): no refund, first person on the list gets the spot
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = :soon and status = 'booked'));
select pg_temp.ok((select credits from profiles where id = auth.uid()) = 3, 'cancelling within 24h loses the credit');
reset role;
select pg_temp.ok((select status from bookings where member_id = '00000000-0000-0000-0000-000000000003' and session_id = :soon
                   and status <> 'cancelled') = 'booked', 'the first person on the waiting list is booked in');
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000003') = 3,
  'the promoted member is charged 1 credit');
select pg_temp.ok(exists (select 1 from notifications where member_id = '00000000-0000-0000-0000-000000000003' and title = 'You''re in!'),
  'the promoted member gets a "You''re in!" notification');
select pg_temp.ok((select count(*) from bookings where session_id = :soon and status = 'booked') = 2, 'the class never goes over capacity');

-- 6. someone on the list with no credits is skipped
update profiles set credits = 0 where id = '00000000-0000-0000-0000-000000000004';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000005'); select book_class(:soon);  -- 3rd on list
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
select cancel_booking((select id from bookings where member_id = auth.uid() and session_id = :soon and status = 'booked'));
reset role;
select pg_temp.ok((select status from bookings where member_id = '00000000-0000-0000-0000-000000000004' and session_id = :soon) = 'cancelled',
  'a waitlisted member with no credits is skipped');
select pg_temp.ok((select status from bookings where member_id = '00000000-0000-0000-0000-000000000005' and session_id = :soon) = 'booked',
  'and the spot goes to the next person');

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

-- 10. new billing period: unused credits reset to the tier amount (no roll-over by default)
select grant_period_credits('00000000-0000-0000-0000-000000000006', (select id from tiers where name = 'Silver'));
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000006') = 8,
  'a new Silver month resets credits to 8');
select pg_temp.ok((select count(*) from credit_ledger where member_id = '00000000-0000-0000-0000-000000000006') >= 4,
  'every credit change is recorded in the history');

-- 11. raising capacity fills spots from the waiting list
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000007'); select book_class(:soon);  -- waitlist
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
update sessions set capacity = 3 where id = :soon;
reset role;
select pg_temp.ok((select status from bookings where member_id = '00000000-0000-0000-0000-000000000007' and session_id = :soon) = 'booked',
  'adding a spot to a full class books in the next person on the list');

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

-- 15. no-show: one credit off next month
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000000');
select admin_set_attendance((select id from bookings where member_id = '00000000-0000-0000-0000-000000000008'
                             and session_id = '11111111-0000-0000-0000-000000000003'), false);
reset role;
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000008') = 1,
  'a no-show is recorded against next month');
select grant_period_credits('00000000-0000-0000-0000-000000000008', (select id from tiers where name = 'Silver'));
select pg_temp.ok((select credits from profiles where id = '00000000-0000-0000-0000-000000000008') = 7,
  'next month she gets 7 credits instead of 8');
select pg_temp.ok((select pending_penalty from profiles where id = '00000000-0000-0000-0000-000000000008') = 0,
  'and the penalty is cleared after it is applied');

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
update profiles set credits = 0 where id = '00000000-0000-0000-0000-000000000008';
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
\echo ALL BOOKING TESTS PASSED
