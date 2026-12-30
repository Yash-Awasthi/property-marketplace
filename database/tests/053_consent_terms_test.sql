-- Rule tests for 053_consent_terms.sql.
select expect_refused('only a consent has a range', $$insert into authority (offer_id, kind, price_low_paise, price_high_paise) select id, 'title', 1, 2 from offer limit 1$$, 'range_is_of_a_consent');
select expect_refused('a range has both ends', $$insert into authority (offer_id, kind, price_low_paise) select id, 'owner_consent', 1 from offer limit 1$$, 'range_is_whole');
select expect_refused('a range goes up', $$insert into authority (offer_id, kind, price_low_paise, price_high_paise) select id, 'owner_consent', 2, 1 from offer limit 1$$, 'range_is_whole');
select expect_refused('an owner asks for no brokerage', $$update offer set seller_role = 'owner', brokerage_paise = 100 where id = (select id from offer limit 1)$$, 'only_a_broker_asks_brokerage');
