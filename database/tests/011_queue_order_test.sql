-- Rule tests for 011_queue_order.sql. Run after the 001 to 010 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into document (id, account_id, kind, storage_key, look_first) values
  ('00000000-0000-7000-8000-000000001101', '00000000-0000-7000-8000-000000000901', 'identity', 'k1101', true),
  ('00000000-0000-7000-8000-000000001102', '00000000-0000-7000-8000-000000000901', 'identity', 'k1102', false);
set role marketplace_app;
select set_config('app.account_id', '', false);
select expect('a paper itself stays hidden', (select count(*) = 0 from document where id = '00000000-0000-7000-8000-000000001101'));
select expect('a doubtful paper is known to the queue', paper_looks_first('00000000-0000-7000-8000-000000001101'));
select expect('an ordinary paper is not', not paper_looks_first('00000000-0000-7000-8000-000000001102'));
select expect('no paper is not', not paper_looks_first(null));
reset role;
