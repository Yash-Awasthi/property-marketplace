-- Rule tests for 005_complaint_chat.sql. Run after the 001 to 004 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

update complaint set conversation_id = '00000000-0000-7000-8000-0000000000e1' where id = '00000000-0000-7000-8000-000000000201';
select expect('a report names its chat', (select conversation_id = '00000000-0000-7000-8000-0000000000e1' from complaint where id = '00000000-0000-7000-8000-000000000201'));
select expect_refused('the named chat must exist', $$update complaint set conversation_id = uuidv7() where id = '00000000-0000-7000-8000-000000000201'$$, 'complaint_conversation_id_fkey');
