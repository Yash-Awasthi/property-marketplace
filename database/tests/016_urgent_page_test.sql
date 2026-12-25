-- Rule tests for 016_urgent_page.sql. Run after the 001 to 015 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

select expect('a complaint says when the person on call heard of it', (
  select data_type = 'timestamp with time zone' and is_nullable = 'YES' from information_schema.columns
  where table_name = 'complaint' and column_name = 'paged_at'));
select expect('nobody is taken to have heard of it by themselves', (
  select column_default is null from information_schema.columns
  where table_name = 'complaint' and column_name = 'paged_at'));
