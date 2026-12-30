select expect('an offer is about its seller', (select bool_and(person_behind(id) = seller_id) from offer));
select expect('a chat message is about its sender', (select count(*) > 0 and bool_and(person_behind(id) = sender_id) from message));
select expect('an unknown subject is about nobody', person_behind(gen_random_uuid()) is null);
