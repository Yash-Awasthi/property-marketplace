-- Rule tests for 030_saved_changes.sql.
\set ON_ERROR_STOP on
set client_min_messages = notice;
select expect('changed offers are found by their time', exists (select 1 from pg_indexes where indexname = 'offer_updated'));
