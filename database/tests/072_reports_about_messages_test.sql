select expect('an offer is about its seller', (select bool_and(about_seller(id, seller_id)) from offer));
select expect('a chat message is about its sender', (select count(*) > 0 and bool_and(about_seller(id, sender_id)) from message));
select expect('and about nobody else', (select not bool_or(about_seller(id, gen_random_uuid())) from message));
select expect('an unknown subject is about nobody', not about_seller(gen_random_uuid(), gen_random_uuid()));
