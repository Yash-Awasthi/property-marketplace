-- Rule tests for 012_refused_paper.sql. Run after the 001 to 011 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into document (id, account_id, kind, storage_key, state) values
  ('00000000-0000-7000-8000-000000001201', '00000000-0000-7000-8000-000000000001', 'identity', 'k1201', 'ready');
set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000001', false);
select expect('the owner cannot refuse their own paper', refuse_document('00000000-0000-7000-8000-000000001201', 'not mine to refuse') is null);
select set_config('app.account_id', '00000000-0000-7000-8000-000000000901', false);
select expect('a reviewer without a case cannot refuse a paper', refuse_document('00000000-0000-7000-8000-000000001201', 'never opened') is null);
reset role;
select expect('the paper is still there', (select state = 'ready' from document where id = '00000000-0000-7000-8000-000000001201'));
