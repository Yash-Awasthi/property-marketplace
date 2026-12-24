-- Rule tests for 003_access.sql. Run after the 001 and 002 tests, which add the sample data.
-- People: ...01 is the owner, ...02 is a broker outside the chat, ...03 is the buyer.
\set ON_ERROR_STOP on
set client_min_messages = notice;

select expect_error('sign-in code stops after five attempts', $$insert into sign_in_code (contact_hash, code_hash, attempts, expires_at) values ('\x01', '\x01', 6, now() + interval '5 minutes')$$);
select expect_error('sign-in code lasts five minutes at most', $$insert into sign_in_code (contact_hash, code_hash, expires_at) values ('\x01', '\x01', now() + interval '1 hour')$$);
select expect_error('security notices cannot be switched off', $$insert into notification_choice values ('00000000-0000-7000-8000-000000000003', 'security', 'site', false)$$);

select set_config('app.account_id', '00000000-0000-7000-8000-000000000001', false);
update property set latitude = 21.2520 where id = '00000000-0000-7000-8000-0000000000c1';
select expect('moving a pin is recorded with the person', (select count(*) = 1 from property_change where changed_by = '00000000-0000-7000-8000-000000000001' and (before ->> 'latitude')::float8 = 21.2514 and (after ->> 'latitude')::float8 = 21.2520));
select expect_error('property changes cannot be erased', $$delete from property_change$$);

insert into complaint (id, category, subject_type, description, acknowledge_by, resolve_by) values
  ('00000000-0000-7000-8000-000000000201', 'fake', 'offer', 'Test', now() + interval '48 hours', now() + interval '7 days');
select expect_error('first reviewer cannot hear the appeal', $$insert into complaint_appeal (complaint_id, raised_by, reason, first_reviewer, reviewer_id) values ('00000000-0000-7000-8000-000000000201', '00000000-0000-7000-8000-000000000003', 'x', '00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-000000000002')$$);
select expect_error('staff access is short', $$insert into staff_access (staff_id, subject_type, subject_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000002', 'document', uuidv7(), 'Checking a reported paper', now() + interval '30 days')$$);

insert into document (id, account_id, kind, storage_key) values ('00000000-0000-7000-8000-000000000301', '00000000-0000-7000-8000-000000000001', 'deed', 'k1');

grant execute on function expect(text, boolean), expect_error(text, text) to marketplace_app;
set role marketplace_app;

select set_config('app.account_id', '', false);
select expect('no identity sees no messages', (select count(*) = 0 from message));
select expect('no identity sees no documents', (select count(*) = 0 from document));

select set_config('app.account_id', '00000000-0000-7000-8000-000000000003', false);
select expect('buyer reads own chat', (select count(*) = 1 from message));
select expect('buyer cannot see ownership papers', (select count(*) = 0 from document));
select expect_error('nobody can send as someone else', $$insert into message values ('00000000-0000-7000-8000-0000000000e1', 2, uuidv7(), '00000000-0000-7000-8000-000000000001', 'text', 'forged')$$);
insert into message values ('00000000-0000-7000-8000-0000000000e1', 2, uuidv7(), '00000000-0000-7000-8000-000000000003', 'text', 'second');

select set_config('app.account_id', '00000000-0000-7000-8000-000000000002', false);
select expect('outsider reads no messages', (select count(*) = 0 from message));
select expect_error('outsider cannot join a chat', $$insert into message values ('00000000-0000-7000-8000-0000000000e1', 3, uuidv7(), '00000000-0000-7000-8000-000000000002', 'text', 'intruder')$$);
select expect('outsider sees no documents', (select count(*) = 0 from document));
select expect_error('application cannot delete audit records', $$delete from audit_event$$);

select expect_error('ordinary account cannot give itself staff access', $$insert into staff_access (staff_id, subject_type, subject_id, reason, expires_at) values ('00000000-0000-7000-8000-000000000002', 'conversation', '00000000-0000-7000-8000-0000000000e1', 'Reported for payment fraud', now() + interval '1 hour')$$);
reset role;
-- Somebody else reported this chat. Without such a case nothing opens.
insert into complaint (id, category, subject_type, conversation_id, raised_by, description, acknowledge_by, resolve_by) values
  ('00000000-0000-7000-8000-000000000202', 'fraud', 'service', '00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000003', 'Asked for a fee', now() + interval '48 hours', now() + interval '7 days');
insert into account_role (account_id, role) values ('00000000-0000-7000-8000-000000000002', 'reviewer');
set role marketplace_app;
insert into staff_access (staff_id, subject_type, subject_id, complaint_id, reason, expires_at) values
  ('00000000-0000-7000-8000-000000000002', 'conversation', '00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000202', 'Reported for payment fraud', now() + interval '1 hour');
select expect('staff with a case can read that chat', (select count(*) = 2 from message));
select expect_error('staff with a case still cannot write in it', $$insert into message values ('00000000-0000-7000-8000-0000000000e1', 3, uuidv7(), '00000000-0000-7000-8000-000000000002', 'text', 'staff')$$);
reset role;
