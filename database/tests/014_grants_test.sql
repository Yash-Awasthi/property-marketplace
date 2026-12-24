-- Rule tests for 014_grants.sql. Run after the 001 to 013 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

select expect('a stranger has no phone', not account_has_phone('00000000-0000-7000-8000-00000000ffff'));
set role marketplace_app;
select expect('the website may ask whether there is a phone', account_has_phone('00000000-0000-7000-8000-000000000001') is not null);
select expect_refused('and never sees its hash', $$select phone_hash from account limit 1$$, 'permission denied');
reset role;
select expect('only the worker deletes a price', has_table_privilege('marketplace_worker', 'locality_price', 'delete')
  and not has_table_privilege('marketplace_app', 'locality_price', 'delete'));
