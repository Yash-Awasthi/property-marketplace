-- Rule tests for 021_search_row_more.sql. Run after the tests before it.
\set ON_ERROR_STOP on
set client_min_messages = notice;

select expect('the searches by price and seller have their indexes', (
  select count(*) = 4 from pg_indexes where tablename = 'search_row'
    and indexname in ('search_row_shared_most', 'search_row_shared_low', 'search_row_shared_high', 'search_row_offers')));
