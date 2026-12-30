select expect('account plans are gone', to_regclass('subscription') is null and to_regclass('plan') is null);
select expect('a payment is for an order or an advert', exists (
  select 1 from pg_constraint where conname = 'payment_is_for_one_thing' and pg_get_constraintdef(oid) not like '%subscription%'));
select expect('a person still cannot change what a payment is for', exists (
  select 1 from pg_trigger where tgrelid = 'payment'::regclass and tgname = 'decided_update' and pg_get_triggerdef(oid) like '%fee_order_id%'));
