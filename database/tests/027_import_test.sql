-- Rule tests for 027_import.sql. Run after the others, which add the sample data.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into offer (id, property_id, seller_id, seller_role, intent, price_paise)
  select '00000000-0000-7000-8000-000000002701', property_id, '00000000-0000-7000-8000-000000000003', 'owner', 'rent', 100000
  from offer where id = '00000000-0000-7000-8000-0000000000d1';
insert into listing_import (id, account_id, file_name, file_hash, state, rows_total)
  values ('00000000-0000-7000-8000-000000002711', '00000000-0000-7000-8000-000000000003', 'c.csv', '\x27', 'done', 1);
insert into listing_import_row (import_id, line, facts, state, offer_id)
  values ('00000000-0000-7000-8000-000000002711', 2, '{}', 'made', '00000000-0000-7000-8000-000000002701');

set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000000001';
select expect('a draft of another is not dropped', not drop_import_draft('00000000-0000-7000-8000-000000002701'));
set app.account_id = '00000000-0000-7000-8000-000000000003';
select expect('a public offer is not dropped', not drop_import_draft('00000000-0000-7000-8000-0000000000d1'));
select expect('the own draft of a file is dropped', drop_import_draft('00000000-0000-7000-8000-000000002701'));
reset app.account_id;
reset role;
select expect('with its history', not exists (select 1 from offer_event where offer_id = '00000000-0000-7000-8000-000000002701')
  and not exists (select 1 from offer where id = '00000000-0000-7000-8000-000000002701'));
select expect('the place of others stays', exists (select 1 from offer where id = '00000000-0000-7000-8000-0000000000d1'));
select expect_error('history is append-only again', $$delete from offer_event where offer_id = '00000000-0000-7000-8000-0000000000d1'$$);
