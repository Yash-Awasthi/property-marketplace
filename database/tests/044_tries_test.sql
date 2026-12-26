select expect('nothing has failed under a new version', (select bool_and(failed_offers = '{}') from state_rule_set));
select expect('a row of a file starts without a try', (
  select column_default = '0' and is_nullable = 'NO' from information_schema.columns
  where table_name = 'listing_import_row' and column_name = 'tries'));
