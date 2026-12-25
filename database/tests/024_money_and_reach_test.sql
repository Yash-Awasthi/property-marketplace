-- Rule tests for 024_money_and_reach.sql. Run after the others, which add the sample data.
-- Payment ...123 of person ...01 and the offices of 023 are used here.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into invoice_series (name) values ('T/26-27');
insert into tax_invoice (id, kind, payment_id, series, serial, number, buyer_name, place_of_supply, tax_percent, net_paise, central_paise, state_paise, total_paise)
  values ('00000000-0000-7000-8000-000000002401', 'invoice', '00000000-0000-7000-8000-000000000123', 'T/26-27', 1, 'T/26-27/1', 'Owner', 'CG', 18, 50000, 4500, 4500, 59000);
select expect_refused('an invoice is never changed', $$update tax_invoice set buyer_name = 'Another'$$, 'an invoice is never changed');
select expect_error('one invoice for a payment', $$insert into tax_invoice (kind, payment_id, series, serial, number, buyer_name, place_of_supply, tax_percent, net_paise, total_paise) values ('invoice', '00000000-0000-7000-8000-000000000123', 'T/26-27', 2, 'T/26-27/2', 'Owner', 'CG', 0, 1, 1)$$);
select expect_error('the parts make the total', $$insert into tax_invoice (kind, payment_id, refund_id, series, serial, number, buyer_name, place_of_supply, tax_percent, net_paise, total_paise) select 'credit_note', payment_id, id, 'T/26-27', 3, 'T/26-27/3', 'Owner', 'CG', 0, 1, 2 from refund limit 1$$);
select expect_error('a credit note names its refund', $$insert into tax_invoice (kind, payment_id, series, serial, number, buyer_name, place_of_supply, tax_percent, net_paise, total_paise) values ('credit_note', '00000000-0000-7000-8000-000000000123', 'T/26-27', 4, 'T/26-27/4', 'Owner', 'CG', 0, 1, 1)$$);
select expect_error('one tax or two halves, not both', $$insert into tax_invoice (kind, payment_id, refund_id, series, serial, number, buyer_name, place_of_supply, tax_percent, net_paise, central_paise, joint_paise, total_paise) select 'credit_note', payment_id, id, 'T/26-27', 5, 'T/26-27/5', 'Owner', 'CG', 0, 1, 1, 1, 3 from refund limit 1$$);
select expect('nobody but the owner of the tables removes an invoice',
  not has_table_privilege('marketplace_app', 'tax_invoice', 'delete') and not has_table_privilege('marketplace_worker', 'tax_invoice', 'delete')
  and not has_table_privilege('marketplace_app', 'tax_invoice', 'update'));
select expect_error('a difference is explained in words', $$insert into payment_difference (day, reference, kind, explained_at) values (current_date, 'x', 'missing_here', now())$$);

select expect_error('figures of fewer than ten people are not kept', $$insert into report_figure (month, figure, value, people) values ('2026-12-01', 'offers', 9, 9)$$);
select expect_error('a figure is for a whole month', $$insert into report_figure (month, figure, value, people) values ('2026-12-02', 'offers', 10, 10)$$);
select expect_error('prices of sales have their period in order', $$insert into registered_price (locality_id, type, period_from, period_to, source, sales, median_paise_per_sqft, source_date) values ('00000000-0000-7000-8000-0000000000b1', 'plot', '2026-02-01', '2026-01-01', 'x', 10, 1, '2026-03-01')$$);

insert into partner_key (organisation_id, name, shown, key_hash, rights, created_by, ends_at) values
  ('00000000-0000-7000-8000-000000002311', 'Our program', 'pk_ab', '\x2401', array['listings.write'], '00000000-0000-7000-8000-000000000001', now() + interval '1 year'),
  ('00000000-0000-7000-8000-000000002312', 'Another', 'pk_cd', '\x2402', array['leads.read'], '00000000-0000-7000-8000-000000000003', now() + interval '1 year');
select expect_error('a key has only known rights', $$insert into partner_key (organisation_id, name, shown, key_hash, rights, created_by, ends_at) values ('00000000-0000-7000-8000-000000002311', 'x', 'x', '\x2403', array['everything'], '00000000-0000-7000-8000-000000000001', now() + interval '1 day')$$);
select expect_error('events go to safe addresses only', $$insert into partner_address (organisation_id, url, secret_encrypted, events, created_by) values ('00000000-0000-7000-8000-000000002311', 'http://office.test/events', '\x01', array['lead'], '00000000-0000-7000-8000-000000000001')$$);

set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000000001';
select expect('an office sees its own keys', (select array_agg(name) = array['Our program'] from partner_key));
select expect('a person sees the own invoice', (select count(*) = 1 from tax_invoice));
set app.account_id = '00000000-0000-7000-8000-000000000003';
select expect('another person does not', (select count(*) = 0 from tax_invoice));
select expect('the figures and the differences are for staff', (select count(*) = 0 from report_figure) and (select count(*) = 0 from payment_difference));
reset app.account_id;
reset role;
