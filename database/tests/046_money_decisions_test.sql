insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-000000000461', '\x0461', 'Who would pay');
insert into payment (id, account_id, subscription_id, amount_paise)
  values ('00000000-0000-7000-8000-000000000462', '00000000-0000-7000-8000-000000000461', '00000000-0000-7000-8000-00000000c031', 118);
insert into subscription (id, account_id, plan_id, terms_copy, starts_at, ends_at)
  values ('00000000-0000-7000-8000-000000000463', '00000000-0000-7000-8000-000000000461', '00000000-0000-7000-8000-00000000b031', '{}', now(), now() + interval '1 day');
insert into verification (id, account_id, kind, provider) values ('00000000-0000-7000-8000-000000000464', '00000000-0000-7000-8000-000000000461', 'identity', 'staff');

set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000000461';
select expect_refused('nobody says that their own payment arrived', $$update payment set status = 'paid', paid_at = now(), provider_reference = 'x', invoice_number = 'x' where id = '00000000-0000-7000-8000-000000000462'$$, 'a person does not decide this in payment');
select expect_refused('nobody makes a plan longer', $$update subscription set ends_at = now() + interval '1 year' where id = '00000000-0000-7000-8000-000000000463'$$, 'a person does not decide this in subscription');
select expect_refused('nobody passes their own check', $$update verification set result = 'passed' where id = '00000000-0000-7000-8000-000000000464'$$, 'a person does not decide this in verification');
update subscription set cancelled_at = now() where id = '00000000-0000-7000-8000-000000000463';
update verification set result = 'expired', checked_at = now() where id = '00000000-0000-7000-8000-000000000464';
select expect('a person ends a plan and a check of their own', (
  select cancelled_at is not null from subscription where id = '00000000-0000-7000-8000-000000000463')
  and (select result = 'expired' from verification where id = '00000000-0000-7000-8000-000000000464'));
reset app.account_id;
reset role;
