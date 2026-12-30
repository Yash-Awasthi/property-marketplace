-- Rule tests for 052_learned_areas.sql.
select expect_refused('a learned area lies in a town', $$update locality set learned = true, parent_id = null$$, 'learned_is_an_area');
select expect_refused('a place does not become itself', $$update locality set merged_into = id$$, 'not_merged_into_itself');
select expect_refused('a typed name has at least two letters', $$update property set area_name = 'x'$$, 'property_area_name_check');
select expect('a changed area is built into the search again', (select pg_get_triggerdef(oid) like '%area_id%' from pg_trigger where tgname = 'property_search'));
select expect('a missed search says nothing of a person', not exists (
  select 1 from information_schema.columns where table_name = 'search_miss' and column_name ~ 'account|person|browser|address'));
select expect('far names are a kind of signal', (select pg_get_constraintdef(oid) like '%far_area%' from pg_constraint where conname = 'fraud_signal_kind_check'));
