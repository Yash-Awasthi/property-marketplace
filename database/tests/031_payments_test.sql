insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-00000000a031', '\x31', 'Payer');
insert into plan (id, name, price_paise, tax_percent, days, promises, refund_terms, active_from)
  values ('00000000-0000-7000-8000-00000000b031', 'Plan', 100, 18, 30, '{}', 'Terms of the refund', now());
insert into subscription (id, account_id, plan_id, terms_copy, starts_at, ends_at)
  values ('00000000-0000-7000-8000-00000000c031', '00000000-0000-7000-8000-00000000a031', '00000000-0000-7000-8000-00000000b031', '{}', now(), now() + interval '1 day');
insert into payment (id, account_id, subscription_id, amount_paise)
  values ('00000000-0000-7000-8000-00000000d031', '00000000-0000-7000-8000-00000000a031', '00000000-0000-7000-8000-00000000c031', 118);
select expect_error('a paid payment has an invoice', $$update payment set status = 'paid', paid_at = now(), provider_reference = 'p031' where id = '00000000-0000-7000-8000-00000000d031'$$);
insert into payment (account_id, subscription_id, amount_paise, status, paid_at, provider_reference, second_of)
  values ('00000000-0000-7000-8000-00000000a031', '00000000-0000-7000-8000-00000000c031', 118, 'paid', now(), 'q031', '00000000-0000-7000-8000-00000000d031');
select expect('only money paid twice needs none', (select count(*) = 1 from payment where second_of is not null));
