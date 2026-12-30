-- Rule tests for 054_claims.sql.
select expect_refused('a claim is never public', $$update offer set claim = true where id = (select id from offer where status = 'live' limit 1)$$, 'claim_is_of_an_owner');
select expect_refused('only an owner claims', $$update offer set claim = true, status = 'closed' where id = (select id from offer where seller_role = 'broker' limit 1)$$, 'claim_is_of_an_owner');
