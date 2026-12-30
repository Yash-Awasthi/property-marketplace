select expect_refused('a decided message names who decided it', $$
  insert into held_message (id, conversation_id, sender_id, body, reason, state)
  select gen_random_uuid(), c.id, c.buyer_id, 'x', 'contact', 'released' from conversation c limit 1
$$, 'decided_by_somebody');
select expect('a signal can be about sharing contacts', exists (
  select 1 from pg_constraint where conname = 'fraud_signal_kind_check' and pg_get_constraintdef(oid) like '%contact_sharing%'));
