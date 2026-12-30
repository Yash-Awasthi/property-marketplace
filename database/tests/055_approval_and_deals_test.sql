-- Rule tests for 055_approval_and_deals.sql.
select expect_refused('nobody buys from themself', $$insert into deal (offer_id, seller_id, buyer_id, conversation_id, reason) select id, seller_id, seller_id, gen_random_uuid(), 'sold' from offer limit 1$$, 'deal_of_two');
select expect_refused('a buyer has a chat', $$insert into deal (offer_id, seller_id, buyer_id, reason) select o.id, o.seller_id, a.id, 'sold' from offer o join account a on a.id <> o.seller_id limit 1$$, 'deal_buyer_has_a_chat');
select expect_refused('only a confirmed deal counts', $$insert into deal (offer_id, seller_id, reason, counts) select id, seller_id, 'sold', true from offer limit 1$$, 'deal_counts_when_confirmed');
select expect('nobody is verified without deals', not exists (select 1 from account where verified_seller(id)));
