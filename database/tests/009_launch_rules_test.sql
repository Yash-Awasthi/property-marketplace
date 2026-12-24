-- Rule tests for 009_launch_rules.sql. Run after the 001 to 008 tests.
-- People: ...01 is the owner, ...02 is a reviewer, ...03 is the buyer, ...901 is another reviewer.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-000000000901', '\x0901', 'Second reviewer');
insert into account_role (account_id, role) values ('00000000-0000-7000-8000-000000000901', 'reviewer');

-- Accounts
select expect_refused('notices have one of two languages', $$update account set notice_language = 'fr' where id = '00000000-0000-7000-8000-000000000901'$$, 'account_notice_language_check');
insert into session (account_id, token_hash, expires_at) values ('00000000-0000-7000-8000-000000000901', '\x0901', now() + interval '1 day');
select expect('a session is a full one unless said', (select scope = 'full' and fresh_until is null from session where token_hash = '\x0901'));
select expect_refused('a session is full or for an appeal', $$update session set scope = 'staff' where token_hash = '\x0901'$$, 'session_scope_check');
insert into contact_change (id, account_id, kind, new_hash, new_encrypted, code_hash, code_ends_at, stop_hash) values
  ('00000000-0000-7000-8000-000000000911', '00000000-0000-7000-8000-000000000003', 'email', '\x01', '\x01', '\x01', now() + interval '5 minutes', '\x0911');
select expect_refused('a new contact waits only after its code was right', $$update contact_change set waiting_until = now() where id = '00000000-0000-7000-8000-000000000911'$$, 'contact_change_check');
select expect_refused('a code is tried five times', $$update contact_change set attempts = 6 where id = '00000000-0000-7000-8000-000000000911'$$, 'contact_change_attempts_check');
update contact_change set confirmed_at = now(), waiting_until = now() + interval '72 hours' where id = '00000000-0000-7000-8000-000000000911';
select expect('the old contact stops a change by its link', (select stop_contact_change('\x0911') = '00000000-0000-7000-8000-000000000003'));
select expect('a stopped change stays stopped', (select stop_contact_change('\x0911') is null));
select expect_refused('a stopped change is not done', $$update contact_change set done_at = now() where id = '00000000-0000-7000-8000-000000000911'$$, 'contact_change_check1');
select expect_refused('nobody stores less than nothing', $$insert into account_storage (account_id, bytes) values ('00000000-0000-7000-8000-000000000003', -1)$$, 'account_storage_bytes_check');

-- Checks, properties and offers
insert into offer_check (offer_id, kind) values ('00000000-0000-7000-8000-0000000000d1', 'site_visit');
select expect('a visit is a check of its own', (select result = 'pending' from offer_check where offer_id = '00000000-0000-7000-8000-0000000000d1' and kind = 'site_visit'));
select expect_refused('an unknown check is refused', $$insert into offer_check (offer_id, kind) values ('00000000-0000-7000-8000-0000000000d1', 'horoscope')$$, 'offer_check_kind_check');
update property set pin_code = '492002' where id = '00000000-0000-7000-8000-0000000000c1';
select expect('a changed PIN code is in the history', (select count(*) = 1 from property_change where before ->> 'pin_code' = '492001' and after ->> 'pin_code' = '492002'));
update property set boundary_geojson = '{"type": "Polygon"}' where id = '00000000-0000-7000-8000-0000000000c1';
select expect('a changed boundary is in the history', (select count(*) = 1 from property_change where after -> 'boundary' ->> 'type' = 'Polygon' and before -> 'boundary' = 'null'));
select expect_refused('a yes to the exact place names its text', $$update offer set public_place_agreed_at = now() where id = '00000000-0000-7000-8000-0000000000d1'$$, 'public_place_is_complete');
select expect_refused('nobody confirms their own report of a sale', $$insert into sale_report (offer_id, reported_by, owner_id, reason, answer_by) values ('00000000-0000-7000-8000-0000000000d2', '00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-000000000002', 'sold', now())$$, 'sale_report_check');
insert into sale_report (offer_id, reported_by, owner_id, reason, answer_by) values ('00000000-0000-7000-8000-0000000000d2', '00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-000000000001', 'sold', now() + interval '7 days');
select expect_refused('one question about a sale at a time', $$insert into sale_report (offer_id, reported_by, owner_id, reason, answer_by) values ('00000000-0000-7000-8000-0000000000d2', '00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-000000000001', 'let', now())$$, 'sale_report_open');
insert into offer_view (offer_id, visitor) values ('00000000-0000-7000-8000-0000000000d1', '\x01');
select expect_refused('a visitor counts once a day', $$insert into offer_view (offer_id, visitor) values ('00000000-0000-7000-8000-0000000000d1', '\x01')$$, 'offer_view_pkey');

-- Places and state rules
select expect_refused('nobody approves their own import', $$insert into place_import (kind, file_name, rows, requested_by, approved_by) values ('locality', 'a.csv', '[]', '00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-000000000001')$$, 'import_needs_second_person');
select expect_refused('an import is used only after approval', $$insert into place_import (kind, file_name, rows, requested_by, applied_at) values ('locality', 'a.csv', '[]', '00000000-0000-7000-8000-000000000001', now())$$, 'place_import_check');
select expect_refused('a place is not inside itself', $$update locality set parent_id = id where id = '00000000-0000-7000-8000-0000000000b1'$$, 'not_inside_itself');
select expect_refused('one person cannot open a state', $$insert into state_rule_set (state_code, version, open_to_public, rules, sources, reviewed_by, effective_from, proposed_by) values ('KL', 1, true, '{}', '[]', 'x', '2026-01-01', '00000000-0000-7000-8000-000000000001')$$, 'opening_is_approved');
select expect_refused('the second person is another one', $$insert into state_rule_set (state_code, version, open_to_public, rules, sources, reviewed_by, effective_from, proposed_by, approved_by) values ('KL', 1, true, '{}', '[]', 'x', '2026-01-01', '00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-000000000001')$$, 'opening_needs_second_person');

-- Files
insert into media (id, offer_id, kind, picture_hash) values
  ('00000000-0000-7000-8000-000000000921', '00000000-0000-7000-8000-0000000000d1', 'photo', -1),
  ('00000000-0000-7000-8000-000000000922', '00000000-0000-7000-8000-0000000000d1', 'photo', (-1::bigint) # 281479271743489),
  ('00000000-0000-7000-8000-000000000923', '00000000-0000-7000-8000-0000000000d1', 'photo', null);
select expect('pictures three bits apart share a part of the hash', (select a.picture_parts && b.picture_parts from media a, media b where a.id = '00000000-0000-7000-8000-000000000921' and b.id = '00000000-0000-7000-8000-000000000922'));
select expect('a picture without a hash has no parts', (select picture_parts is null from media where id = '00000000-0000-7000-8000-000000000923'));
select expect_refused('a look at a picture has a known result', $$update media set screening = 'fine' where id = '00000000-0000-7000-8000-000000000921'$$, 'media_screening_check');

-- Chats, visits, calls and reports
select expect('the next message moves the chat up', (select next_message('00000000-0000-7000-8000-0000000000e1') > 0 and (select last_message_at = now() from conversation where id = '00000000-0000-7000-8000-0000000000e1') is not null));
insert into visit (id, conversation_id, starts_at, status, proposed_by) values ('00000000-0000-7000-8000-000000000931', '00000000-0000-7000-8000-0000000000e1', now(), 'disputed', '00000000-0000-7000-8000-000000000003');
select expect_refused('a side says yes or no', $$update visit set buyer_said = 'maybe' where id = '00000000-0000-7000-8000-000000000931'$$, 'visit_buyer_said_check');
select expect_refused('a disputed visit gives no review', $$insert into review (visit_id, author_id, subject_id, rating, body) values ('00000000-0000-7000-8000-000000000931', '00000000-0000-7000-8000-000000000003', '00000000-0000-7000-8000-000000000001', 5, 'Very good seller')$$, 'completed visit');
select expect_refused('a call belongs to a chat or a live check', $$insert into call_record (started_by, outcome) values ('00000000-0000-7000-8000-000000000003', 'ringing')$$, 'call_has_one_subject');
insert into live_video_check (id, offer_id) values ('00000000-0000-7000-8000-000000000941', '00000000-0000-7000-8000-0000000000d1');
insert into call_record (live_video_check_id, started_by, outcome) values ('00000000-0000-7000-8000-000000000941', '00000000-0000-7000-8000-000000000002', 'cancelled');
select expect_refused('a call has one subject only', $$insert into call_record (conversation_id, live_video_check_id, started_by, outcome) values ('00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000941', '00000000-0000-7000-8000-000000000002', 'ringing')$$, 'call_has_one_subject');
select expect_refused('an urgent mark is lowered with a reason', $$update complaint set urgent_lowered_by = '00000000-0000-7000-8000-000000000002' where id = '00000000-0000-7000-8000-000000000201'$$, 'lowering_has_a_reason');
insert into queue_claim values ('offers', '00000000-0000-7000-8000-0000000000d1', '00000000-0000-7000-8000-000000000002', now() + interval '20 minutes');
select expect_refused('one person works on a case', $$insert into queue_claim values ('offers', '00000000-0000-7000-8000-0000000000d1', '00000000-0000-7000-8000-000000000901', now() + interval '20 minutes')$$, 'queue_claim_pkey');
select expect_refused('nobody keeps a case for a day', $$insert into queue_claim values ('offers', uuidv7(), '00000000-0000-7000-8000-000000000901', now() + interval '1 day')$$, 'queue_claim_ends_at_check');

-- Private chats and papers need a case that names them
insert into complaint (id, category, subject_type, subject_id, raised_by, conversation_id, description, acknowledge_by, resolve_by) values
  ('00000000-0000-7000-8000-000000000951', 'fraud', 'service', null, '00000000-0000-7000-8000-000000000003', null, 'About something else', now(), now()),
  ('00000000-0000-7000-8000-000000000952', 'fraud', 'service', null, '00000000-0000-7000-8000-000000000901', '00000000-0000-7000-8000-0000000000e1', 'By the reviewer', now(), now());
insert into document (id, account_id, kind, storage_key) values
  ('00000000-0000-7000-8000-000000000961', '00000000-0000-7000-8000-000000000001', 'identity', 'k961'),
  ('00000000-0000-7000-8000-000000000962', '00000000-0000-7000-8000-000000000001', 'identity', 'k962');
insert into verification (id, account_id, kind, provider, document_id) values
  ('00000000-0000-7000-8000-000000000971', '00000000-0000-7000-8000-000000000001', 'identity', 'staff', '00000000-0000-7000-8000-000000000961');
select expect_refused('a report about something else opens no chat', $$insert into staff_access (staff_id, subject_type, subject_id, complaint_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000901', 'conversation', '00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000951', 'Reported for fraud', now() + interval '30 minutes')$$, 'no open case');
select expect_refused('nobody opens a chat by their own report', $$insert into staff_access (staff_id, subject_type, subject_id, complaint_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000901', 'conversation', '00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000952', 'Reported for fraud', now() + interval '30 minutes')$$, 'no open case');
select expect_refused('no case opens no chat', $$insert into staff_access (staff_id, subject_type, subject_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000901', 'conversation', '00000000-0000-7000-8000-0000000000e1', 'Reported for fraud', now() + interval '30 minutes')$$, 'no open case');
select expect_refused('a paper that waits for nothing stays closed', $$insert into staff_access (staff_id, subject_type, subject_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000901', 'document', '00000000-0000-7000-8000-000000000962', 'Just looking at it', now() + interval '30 minutes')$$, 'no open case');
insert into staff_access (staff_id, subject_type, subject_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000901', 'document', '00000000-0000-7000-8000-000000000961', 'Waiting identity check', now() + interval '30 minutes');
select expect('a waiting check is found and named', (select verification_id = '00000000-0000-7000-8000-000000000971' from staff_access where subject_id = '00000000-0000-7000-8000-000000000961'));
select expect_refused('nobody opens their own paper as staff', $$insert into staff_access (staff_id, subject_type, subject_id, verification_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000001', 'document', '00000000-0000-7000-8000-000000000961', '00000000-0000-7000-8000-000000000971', 'My own paper here', now() + interval '30 minutes')$$, 'no open case');
update verification set result = 'passed', checked_at = now() where id = '00000000-0000-7000-8000-000000000971';
select expect_refused('a decided check opens nothing', $$insert into staff_access (staff_id, subject_type, subject_id, verification_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000901', 'document', '00000000-0000-7000-8000-000000000961', '00000000-0000-7000-8000-000000000971', 'Looking once more', now() + interval '30 minutes')$$, 'no open case');
insert into legal_order (id, kind, authority, reference, demand, subject_type, subject_id, received_at, due_at, recorded_by) values
  ('00000000-0000-7000-8000-000000000981', 'court', 'High Court', 'X/1', 'Give the chat', 'conversation', '00000000-0000-7000-8000-0000000000e1', now(), now() + interval '3 hours', '00000000-0000-7000-8000-000000000002');
insert into staff_access (staff_id, subject_type, subject_id, legal_order_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000901', 'conversation', '00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000981', 'Order of the High Court', now() + interval '30 minutes');
select expect('an order opens the chat it names', (select count(*) = 1 from staff_access where legal_order_id = '00000000-0000-7000-8000-000000000981'));

-- Notices
select expect_refused('a notice ends in a known way', $$update notification set result = 'lost'$$ || '; ' || $$insert into notification (account_id, dedupe_key, channel, template, result) values ('00000000-0000-7000-8000-000000000003', 'k9', 'sms', 'x', 'lost')$$, 'notification_result_check');

-- Access
select expect('no privileged function is open to every role', (
  select count(*) = 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and has_function_privilege('public', p.oid, 'execute')));
set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000001', false);
select expect('a change of contact is hidden from others', (select count(*) = 0 from contact_change));
select expect_error('contacts still cannot be listed', $$select phone_hash from account$$);
select expect('the new account fields can be read', (select count(*) > 0 from account where delete_after is null and restricted_until is null));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000003', false);
select expect('a person sees their own change of contact', (select count(*) = 1 from contact_change));
reset role;
