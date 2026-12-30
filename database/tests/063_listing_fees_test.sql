select expect_refused('a payment is for one thing', $$
  insert into payment (account_id, amount_paise) select seller_id, 100 from offer limit 1
$$, 'payment_is_for_one_thing');

insert into fee_price (tiers, sponsored_paise, added_by, active_from) select '[{"from": 1, "paise": 19900}]', 10000, id, now() - interval '20 days' from account limit 1;
select expect_refused('one price holds for one case', $$
  insert into fee_price (tiers, sponsored_paise, added_by) select '[{"from": 1, "paise": 100}]', 0, id from account limit 1
$$, 'one_fee_price_for_a_case');

select expect('while the fee is off nothing is due', not bool_or(fee_due(id, 3))) from offer;
update product_setting set enabled = true, starts_at = now() - interval '10 days' where name = 'listing_fee';
select expect('a public offer without a place is due', bool_and(fee_due(id, 3))) from offer where status = 'live';

insert into fee_price (city_id, tiers, sponsored_paise, added_by)
  select l.parent_id, '[{"from": 1, "paise": 0}]', 0, (select id from account limit 1)
  from offer o join property p on p.id = o.property_id join locality l on l.id = p.locality_id where o.status = 'live' and l.parent_id is not null limit 1;
