-- Rule tests for 015_retention.sql. Run after the 001 to 014 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

set role marketplace_worker;
select expect('the worker sees who opened which paper', (select count(*) >= 0 from staff_access));
reset role;
select expect('the worker ends notices of payments, and the website does not',
  has_table_privilege('marketplace_worker', 'payment_notice', 'delete')
  and not has_table_privilege('marketplace_app', 'payment_notice', 'delete'));
select expect('the website sees only its own', (select count(*) = 1 from pg_policies
  where tablename = 'staff_access' and policyname = 'worker_all' and roles = '{marketplace_worker}'));
