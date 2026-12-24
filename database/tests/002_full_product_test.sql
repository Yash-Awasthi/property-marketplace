-- Rule tests for 002_full_product.sql. Run after 001_core_test.sql, which adds the sample data.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into visit (id, conversation_id, starts_at, status, proposed_by) values
  ('00000000-0000-7000-8000-000000000101', '00000000-0000-7000-8000-0000000000e1', now(), 'completed', '00000000-0000-7000-8000-000000000003'),
  ('00000000-0000-7000-8000-000000000102', '00000000-0000-7000-8000-0000000000e1', now(), 'proposed', '00000000-0000-7000-8000-000000000003');

insert into review (visit_id, author_id, subject_id, rating, body) values
  ('00000000-0000-7000-8000-000000000101', '00000000-0000-7000-8000-000000000003', '00000000-0000-7000-8000-000000000001', 5, 'Honest and on time.');
select expect('buyer can review after a completed visit', (select count(*) = 1 from review));
select expect_error('no review before the visit happens', $$insert into review (visit_id, author_id, subject_id, rating, body) values ('00000000-0000-7000-8000-000000000102', '00000000-0000-7000-8000-000000000003', '00000000-0000-7000-8000-000000000001', 1, 'Never went there.')$$);
select expect_error('no review by an outsider', $$insert into review (visit_id, author_id, subject_id, rating, body) values ('00000000-0000-7000-8000-000000000101', '00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-000000000001', 1, 'Rival seller here.')$$);

select expect_error('one person cannot approve their own action', $$insert into staff_approval (action, subject_type, subject_id, requested_by, reason, approved_by, decision, decided_at) values ('merge', 'property', uuidv7(), '00000000-0000-7000-8000-000000000001', 'same', '00000000-0000-7000-8000-000000000001', 'approved', now())$$);

insert into call_record (id, conversation_id, started_by, outcome, medium) values
  ('00000000-0000-7000-8000-000000000111', '00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000003', 'answered', 'browser_video');
select expect_error('no recording without both agreements', $$insert into recording (call_id, buyer_agreed_at, delete_after) values ('00000000-0000-7000-8000-000000000111', now(), now())$$);
select expect_error('recording cannot start before agreement', $$insert into recording (call_id, buyer_agreed_at, seller_agreed_at, started_at, delete_after) values ('00000000-0000-7000-8000-000000000111', now(), now(), now() - interval '1 minute', now())$$);

select expect('fee and advertising start switched off', (select bool_and(not enabled) and count(*) = 2 from product_setting));

insert into plan (id, name, price_paise, tax_percent, days, promises, refund_terms, active_from)
  values ('00000000-0000-7000-8000-000000000121', 'Test plan', 50000, 18, 30, '[]', 'Full refund if a promise is missed', now());
insert into subscription (id, account_id, plan_id, terms_copy, starts_at, ends_at)
  values ('00000000-0000-7000-8000-000000000122', '00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-000000000121', '{}', now(), now() + interval '30 days');
insert into payment (id, account_id, subscription_id, amount_paise) values
  ('00000000-0000-7000-8000-000000000123', '00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-000000000122', 59000);
select expect_error('pending payment cannot be refunded', $$insert into refund (payment_id, amount_paise, reason, automatic, due_at) values ('00000000-0000-7000-8000-000000000123', 100, 'x', false, now())$$);
select expect_error('payment is not paid without provider proof', $$update payment set status = 'paid', paid_at = now() where id = '00000000-0000-7000-8000-000000000123'$$);
update payment set status = 'paid', paid_at = now(), provider_reference = 'p1', invoice_number = 'INV-1' where id = '00000000-0000-7000-8000-000000000123';
insert into refund (payment_id, amount_paise, reason, automatic, due_at) values ('00000000-0000-7000-8000-000000000123', 40000, 'part', true, now());
select expect_error('refunds cannot exceed the payment', $$insert into refund (payment_id, amount_paise, reason, automatic, due_at) values ('00000000-0000-7000-8000-000000000123', 19001, 'too much', false, now())$$);
insert into refund (payment_id, amount_paise, reason, automatic, due_at) values ('00000000-0000-7000-8000-000000000123', 19000, 'rest', false, now());
select expect('full refund in parts is allowed', (select sum(amount_paise) = 59000 from refund));

insert into payment_notice (provider_event_id, payload) values ('evt1', '{}');
select expect_error('repeated payment notice is refused', $$insert into payment_notice (provider_event_id, payload) values ('evt1', '{}')$$);

select expect_error('project advert needs a RERA check', $$insert into campaign (account_id, is_project, area, budget_paise, status) values ('00000000-0000-7000-8000-000000000002', true, '{}', 1000, 'running')$$);
select expect_error('advert cannot overspend', $$insert into campaign (account_id, is_project, area, budget_paise, spent_paise) values ('00000000-0000-7000-8000-000000000002', false, '{}', 1000, 1001)$$);

insert into comparison_item values ('00000000-0000-7000-8000-000000000003', 1, '00000000-0000-7000-8000-0000000000c1');
select expect_error('comparison holds four at most', $$insert into comparison_item values ('00000000-0000-7000-8000-000000000003', 5, '00000000-0000-7000-8000-0000000000c2')$$);

insert into notification (account_id, dedupe_key, channel, template) values ('00000000-0000-7000-8000-000000000003', 'm1', 'sms', 'new_message');
select expect_error('same notification is not sent twice', $$insert into notification (account_id, dedupe_key, channel, template) values ('00000000-0000-7000-8000-000000000003', 'm1', 'sms', 'new_message')$$);
