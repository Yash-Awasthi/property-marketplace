update product_setting set enabled = true, starts_at = now() - interval '10 days' where name = 'listing_fee';
update fee_price set active_to = active_from where active_to is null;
insert into fee_price (tiers, sponsored_paise, added_by, active_from)
  select '[{"from": 1, "paise": 19900}]', 10000, id, now() - interval '2 days' from account limit 1;
select expect('a public offer has the days of grace after a price began', not bool_or(fee_due(id, 3))) from offer where status = 'live';
select expect('and is due after them', bool_and(fee_due(id, 1))) from offer where status = 'live';

update fee_price set active_from = now() - interval '20 days', active_to = now() + interval '5 days' where active_to is null;
insert into fee_price (tiers, sponsored_paise, added_by, active_from)
  select '[{"from": 1, "paise": 29900}]', 10000, id, now() + interval '5 days' from account limit 1;
create temp table one as select o.id, o.property_id, o.intent, o.price_paise, o.seller_id from offer o where o.status = 'live' limit 1;
select expect('a price that has not begun does not hold yet',
  (select (tiers -> 0 ->> 'paise')::int = 19900 from fee_price_of(property_id, intent, price_paise))
  and (select (tiers -> 0 ->> 'paise')::int = 29900 from fee_price_of(property_id, intent, price_paise, now() + interval '6 days'))) from one;

insert into fee_place (account_id, price_id, offer_id, sponsored, started_at, paid_until, sponsored_until, stopped_at)
  select seller_id, (select id from fee_price limit 1), id, true, now() - interval '20 days', now() + interval '10 days', now() + interval '4 days',
    now() - interval '2 days' from one;
update property set status = 'frozen' where id = (select property_id from one);
update offer set status = 'checking' where id = (select id from one);
select expect('a second stop keeps the first moment', stopped_at < now() - interval '1 day') from fee_place;
update offer set status = 'live' where id = (select id from one);
select expect('the days stand still on a frozen property', stopped_at is not null) from fee_place;
update offer set status = 'closed' where id = (select id from one);
select expect('and nothing of them is lost when the listing ends', stopped_at is null and paid_until > now() + interval '11 days'
  and sponsored_until between now() + interval '5 days' and now() + interval '7 days') from fee_place;
