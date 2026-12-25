-- 022_more_indexes.sql
select expect('closed offers are found by their property', exists (
  select 1 from pg_indexes where indexname = 'offer_property' and indexdef not like '%WHERE%'));

select expect('a map needs only its index', exists (
  select 1 from pg_indexes where indexname = 'search_row_map' and indexdef like '%(intent, square) INCLUDE (%low%high%)%'));

select expect('partly matching rows are bounded by index', (
  select count(*) = 2 from pg_indexes
  where indexname in ('search_row_shared_most', 'search_row_shared_latest') and indexdef like '%sellers > 1%'));

select expect('no row can lack its bounds', (
  select count(*) = 2 from information_schema.columns
  where table_name = 'search_row' and column_name in ('latest', 'order_most') and is_nullable = 'NO'));
