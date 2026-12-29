-- Rule tests for 051_look_ups.sql.
select expect('an owner finds the brokers they agreed to', exists (select 1 from pg_indexes where indexname = 'authority_granted_by'));
select expect('chats of an offer are still found by an index', exists (select 1 from pg_indexes where tablename = 'conversation' and indexdef like '%(offer_id, buyer_id)%'));
select expect('identities of a property are still found by an index', exists (select 1 from pg_indexes where tablename = 'property_identity' and indexdef like '%(property_id%'));
