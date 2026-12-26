select expect('properties are found by their state', exists (select 1 from pg_indexes where indexname = 'property_state'));
select expect('only offers that a closed state paused are listed', exists (
  select 1 from pg_indexes where indexname = 'offer_state_closed' and indexdef like '%state_closed%'));
select expect('kinds and bedrooms are counted together', exists (
  select 1 from pg_statistic_ext where stxname = 'search_row_kinds' and 'm' = any(stxkind)));
