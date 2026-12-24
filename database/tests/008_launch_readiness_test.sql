-- Rule tests for 008_launch_readiness.sql. Run after the 001 to 007 tests.
-- People: ...02 is a reviewer, ...801 an administrator, ...802 support, ...803 an ordinary account.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into account (id, phone_hash, phone_encrypted, email_encrypted, display_name) values
  ('00000000-0000-7000-8000-000000000801', '\x0801', null, null, 'Admin'),
  ('00000000-0000-7000-8000-000000000802', '\x0802', null, null, 'Support'),
  ('00000000-0000-7000-8000-000000000803', '\x0803', '\xaa', '\xbb', 'Plain');
insert into account_role (account_id, role) values
  ('00000000-0000-7000-8000-000000000801', 'admin'),
  ('00000000-0000-7000-8000-000000000802', 'support');

-- Contact details
select expect('the application cannot read contact columns', (select bool_and(not has_column_privilege('marketplace_app', 'account', name, 'select')) from unnest(array['phone_hash', 'phone_encrypted', 'email_hash', 'email_encrypted']) as name));
select expect('the other account columns stay readable', (select bool_and(has_column_privilege('marketplace_app', 'account', name, 'select')) from unnest(array['id', 'display_name', 'language', 'status', 'adult_confirmed_at', 'created_at', 'deleted_at', 'quiet_from', 'quiet_to']) as name));
set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000803', false);
select expect_refused('contacts cannot be listed', $$select phone_hash from account$$, 'permission denied for table account');
select expect('one account is found by its exact contact', account_by_contact(array['\x0803'::bytea]) = '00000000-0000-7000-8000-000000000803');
select expect('a person reads their own contact', (select phone = '\xaa' and email = '\xbb' from own_contact()));
reset role;

-- Security log
set role marketplace_app;
insert into security_event (kind, account_id) values ('sign_in', '00000000-0000-7000-8000-000000000803');
select expect('an ordinary account reads no security log', (select count(*) = 0 from security_event));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000002', false);
select expect('a reviewer reads no security log', (select count(*) = 0 from security_event));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000801', false);
select expect('an administrator reads the security log', (select count(*) = 1 from security_event));
select expect_refused('the application cannot change the log', $$update security_event set kind = 'x'$$, 'permission denied for table security_event');
select expect_refused('the application cannot erase the log', $$delete from security_event$$, 'permission denied for table security_event');
reset role;
select expect_refused('the log cannot be edited by anyone', $$update security_event set kind = 'x'$$, 'security_event is append-only');
select expect_refused('an address in the log stays short', $$insert into security_event (kind, address) values ('x', repeat('1', 61))$$, 'security_event_address_check');
select expect_refused('a device name in the log stays short', $$insert into security_event (kind, device) values ('x', repeat('d', 201))$$, 'security_event_device_check');
set role marketplace_worker;
select expect('the worker reads the log', (select count(*) = 1 from security_event));
reset role;

-- Orders from courts and authorities
insert into legal_order (id, kind, authority, reference, demand, subject_type, received_at, due_at, recorded_by) values
  ('00000000-0000-7000-8000-000000000811', 'court', 'District Court', 'A', 'Remove it', 'other', now() - interval '9 days', now() + interval '1 day', '00000000-0000-7000-8000-000000000002'),
  ('00000000-0000-7000-8000-000000000812', 'police', 'City Police', 'B', 'Keep it safe', 'other', now() - interval '3 days', now() - interval '1 day', '00000000-0000-7000-8000-000000000002'),
  ('00000000-0000-7000-8000-000000000813', 'regulator', 'RERA office', 'C', 'Send the papers', 'other', now(), now() + interval '10 days', '00000000-0000-7000-8000-000000000002');
insert into legal_order (kind, authority, reference, demand, subject_type, received_at, due_at, recorded_by, action, outcome, decided_by, decided_at)
  values ('government', 'Collector', 'D', 'Remove it', 'other', now() - interval '3 days', now() - interval '1 day', '00000000-0000-7000-8000-000000000002', 'refused', 'Not ours', '00000000-0000-7000-8000-000000000002', now());

select expect_refused('an order comes from a known source', $$update legal_order set kind = 'neighbour' where id = '00000000-0000-7000-8000-000000000813'$$, 'legal_order_kind_check');
select expect_refused('an order names its authority', $$update legal_order set authority = 'ab' where id = '00000000-0000-7000-8000-000000000813'$$, 'legal_order_authority_check');
select expect_refused('an order has a reference', $$update legal_order set reference = '' where id = '00000000-0000-7000-8000-000000000813'$$, 'legal_order_reference_check');
select expect_refused('an order says what it asks', $$update legal_order set demand = 'do' where id = '00000000-0000-7000-8000-000000000813'$$, 'legal_order_demand_check');
select expect_refused('an order is about a known thing', $$update legal_order set subject_type = 'chat', subject_id = uuidv7() where id = '00000000-0000-7000-8000-000000000813'$$, 'legal_order_subject_type_check');
select expect_refused('an order about a thing names it', $$update legal_order set subject_type = 'offer' where id = '00000000-0000-7000-8000-000000000813'$$, '"legal_order_check');
select expect_refused('an order is due after it arrives', $$update legal_order set due_at = received_at where id = '00000000-0000-7000-8000-000000000813'$$, '"legal_order_check');
select expect_refused('an action needs who, when and what happened', $$update legal_order set action = 'removed' where id = '00000000-0000-7000-8000-000000000813'$$, '"legal_order_check');
select expect_refused('a decision needs an action', $$update legal_order set decided_at = now(), decided_by = recorded_by where id = '00000000-0000-7000-8000-000000000813'$$, '"legal_order_check');
select expect_refused('an outcome needs an action', $$update legal_order set outcome = 'x' where id = '00000000-0000-7000-8000-000000000813'$$, '"legal_order_check');
select expect_refused('only known actions are recorded', $$update legal_order set action = 'ignored', outcome = 'x', decided_by = recorded_by, decided_at = now() where id = '00000000-0000-7000-8000-000000000813'$$, 'legal_order_action_check');
select expect('open orders near and past their time are counted', (select near = 2 and late = 1 from open_orders()));

insert into legal_hold (order_id, account_id) values ('00000000-0000-7000-8000-000000000811', '00000000-0000-7000-8000-000000000803');
select expect('a held account is known', is_held('00000000-0000-7000-8000-000000000803'));
select expect_refused('an account is held once for an order', $$insert into legal_hold (order_id, account_id) values ('00000000-0000-7000-8000-000000000811', '00000000-0000-7000-8000-000000000803')$$, 'legal_hold_pkey');
select expect_refused('a release names who released', $$update legal_hold set released_at = now()$$, '"legal_hold_check"');
update legal_hold set released_at = now(), released_by = '00000000-0000-7000-8000-000000000002';
select expect('a released account is not held', not is_held('00000000-0000-7000-8000-000000000803'));

set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000803', false);
select expect('an ordinary account sees no orders or holds', (select count(*) = 0 from legal_order) and (select count(*) = 0 from legal_hold));
select expect_refused('an ordinary account records no order', $$insert into legal_order (kind, authority, reference, demand, subject_type, received_at, due_at, recorded_by) values ('court', 'District Court', 'E', 'Remove it', 'other', now(), now() + interval '1 day', '00000000-0000-7000-8000-000000000803')$$, 'row-level security policy for table "legal_order"');
select expect_refused('an ordinary account places no hold', $$insert into legal_hold (order_id, account_id) values ('00000000-0000-7000-8000-000000000812', '00000000-0000-7000-8000-000000000803')$$, 'row-level security policy for table "legal_hold"');
select expect('an ordinary account learns no members of a chat', (select count(*) = 0 from members_of('00000000-0000-7000-8000-0000000000e1')));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000002', false);
select expect('a reviewer sees orders and holds', (select count(*) = 4 from legal_order) and (select count(*) = 1 from legal_hold));
select expect('a reviewer learns the two members of a chat', (select count(*) = 2 from members_of('00000000-0000-7000-8000-0000000000e1')));
reset role;
set role marketplace_worker;
select expect('the worker sees orders and holds', (select count(*) = 4 from legal_order) and (select count(*) = 1 from legal_hold));
reset role;

-- Incidents with personal data
insert into data_incident (id, title, what_happened, severity, personal_data, noticed_at, cert_in_due, board_due, opened_by) values
  ('00000000-0000-7000-8000-000000000821', 'Lost laptop', 'A laptop was lost', 'high', true, now() - interval '10 hours', now() - interval '4 hours', now() + interval '62 hours', '00000000-0000-7000-8000-000000000801'),
  ('00000000-0000-7000-8000-000000000822', 'Wrong email', 'One email went astray', 'low', true, now(), now() + interval '6 hours', now() + interval '72 hours', '00000000-0000-7000-8000-000000000801');
insert into data_incident (title, what_happened, severity, personal_data, noticed_at, cert_in_due, board_due, opened_by, closed_at, lessons)
  values ('Old matter', 'Closed some time ago', 'low', true, now() - interval '9 days', now() - interval '8 days', now() - interval '6 days', '00000000-0000-7000-8000-000000000801', now(), 'Lock the door');

select expect_refused('an incident has a title', $$update data_incident set title = 'abc' where id = '00000000-0000-7000-8000-000000000822'$$, 'data_incident_title_check');
select expect_refused('an incident says what happened', $$update data_incident set what_happened = 'abc' where id = '00000000-0000-7000-8000-000000000822'$$, 'data_incident_what_happened_check');
select expect_refused('severity is low, medium or high', $$update data_incident set severity = 'huge' where id = '00000000-0000-7000-8000-000000000822'$$, 'data_incident_severity_check');
select expect_refused('the English message says something', $$update data_incident set message_en = 'too short' where id = '00000000-0000-7000-8000-000000000822'$$, 'data_incident_message_en_check');
select expect_refused('the Hindi message says something', $$update data_incident set message_hi = 'too short' where id = '00000000-0000-7000-8000-000000000822'$$, 'data_incident_message_hi_check');
select expect_refused('people are told in both languages', $$update data_incident set tell_people_at = now(), message_en = repeat('a', 30) where id = '00000000-0000-7000-8000-000000000822'$$, '"data_incident_check');
select expect_refused('an incident closes with lessons', $$update data_incident set closed_at = now() where id = '00000000-0000-7000-8000-000000000822'$$, '"data_incident_check');
select expect('open incidents near their time are counted', (select near = 1 from open_incidents()));

insert into data_incident_person (incident_id, account_id) values ('00000000-0000-7000-8000-000000000821', '00000000-0000-7000-8000-000000000803');
select expect_refused('a person is affected once', $$insert into data_incident_person (incident_id, account_id) values ('00000000-0000-7000-8000-000000000821', '00000000-0000-7000-8000-000000000803')$$, 'data_incident_person_pkey');
set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000803', false);
select expect('nothing is shown before a person is told', (select count(*) = 0 from my_incidents()));
reset role;
update data_incident_person set told_at = now();
set role marketplace_app;
select expect('a told person reads their message', (select count(*) = 1 from my_incidents()));
select expect('an affected person reads nothing else', (select count(*) = 0 from data_incident) and (select count(*) = 0 from data_incident_person));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000802', false);
select expect('another person reads no message', (select count(*) = 0 from my_incidents()));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000002', false);
select expect('a reviewer sees no incidents', (select count(*) = 0 from data_incident));
select expect_refused('only an administrator opens an incident', $$insert into data_incident (title, what_happened, severity, personal_data, noticed_at, cert_in_due, board_due, opened_by) values ('Not allowed', 'A reviewer tried', 'low', false, now(), now(), now(), '00000000-0000-7000-8000-000000000002')$$, 'row-level security policy for table "data_incident"');
select set_config('app.account_id', '00000000-0000-7000-8000-000000000801', false);
select expect('an administrator sees incidents and people', (select count(*) = 3 from data_incident) and (select count(*) = 1 from data_incident_person));
reset role;
set role marketplace_worker;
select expect('the worker sees incidents and people', (select count(*) = 3 from data_incident) and (select count(*) = 1 from data_incident_person));
reset role;

-- Nominee
set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000803', false);
insert into nominee (account_id, name, relation, contact_encrypted) values ('00000000-0000-7000-8000-000000000803', 'Asha', 'Sister', '\x01');
select expect('a person reads their own nominee', (select count(*) = 1 from nominee));
select expect_refused('nobody names a nominee for another', $$insert into nominee (account_id, name, relation, contact_encrypted) values ('00000000-0000-7000-8000-000000000003', 'Asha', 'Sister', '\x01')$$, 'row-level security policy for table "nominee"');
select expect('an ordinary account cannot look a nominee up', (select count(*) = 0 from nominee_of('00000000-0000-7000-8000-000000000803')));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000002', false);
select expect('another person sees no nominee', (select count(*) = 0 from nominee));
select expect('a reviewer cannot look a nominee up', (select count(*) = 0 from nominee_of('00000000-0000-7000-8000-000000000803')));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000802', false);
select expect('support looks a nominee up', (select count(*) = 1 from nominee_of('00000000-0000-7000-8000-000000000803')));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000801', false);
select expect('an administrator looks a nominee up', (select count(*) = 1 from nominee_of('00000000-0000-7000-8000-000000000803')));
reset role;
set role marketplace_worker;
select expect('the worker sees nominees', (select count(*) = 1 from nominee));
reset role;
select expect_refused('a nominee has a name', $$update nominee set name = '   '$$, 'nominee_name_check');
select expect_refused('a nominee has a relation', $$update nominee set relation = ''$$, 'nominee_relation_check');
select expect_refused('a person has one nominee', $$insert into nominee (account_id, name, relation, contact_encrypted) values ('00000000-0000-7000-8000-000000000803', 'Ravi', 'Son', '\x01')$$, 'nominee_pkey');

-- Sending, running and function access
insert into notification (account_id, dedupe_key, channel, template) values ('00000000-0000-7000-8000-000000000803', 'r8', 'site', 'x');
select expect('a new notice has no attempts', (select attempts = 0 and next_try_at is null from notification where dedupe_key = 'r8'));
set role marketplace_worker;
insert into system_run (name) values ('rules');
update system_run set details = '{"ok": true}' where name = 'rules';
reset role;
set role marketplace_app;
select expect('the application reads when work last ran', (select details = '{"ok": true}' from system_run where name = 'rules'));
select expect_refused('the application records no run', $$insert into system_run (name) values ('forged')$$, 'permission denied for table system_run');
reset role;
select expect('the worker cannot ask about people', (select bool_and(not has_function_privilege('marketplace_worker', name, 'execute') and has_function_privilege('marketplace_app', name, 'execute')) from unnest(array['account_by_contact(bytea[])', 'own_contact()', 'my_incidents()', 'nominee_of(uuid)', 'members_of(uuid)']) as name));
select expect('the worker keeps the counting functions', (select bool_and(has_function_privilege('marketplace_worker', name, 'execute')) from unnest(array['is_held(uuid)', 'is_admin()', 'open_orders()', 'open_incidents()']) as name));
select set_config('app.account_id', '', false);
