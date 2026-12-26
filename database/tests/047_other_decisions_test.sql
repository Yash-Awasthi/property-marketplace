insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-000000000471', '\x0471', 'Seller of the draft');
insert into offer (id, property_id, seller_id, seller_role, intent, status, price_paise)
  values ('00000000-0000-7000-8000-000000000472', '00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-000000000471', 'broker', 'sale', 'draft', 1);
insert into authority (id, offer_id, kind, granted_by) values ('00000000-0000-7000-8000-000000000473', '00000000-0000-7000-8000-000000000472', 'title', '00000000-0000-7000-8000-000000000471');
insert into locality_review (id, locality_id, author_id, water, body, lives, known_by, state, hidden_reason)
  values ('00000000-0000-7000-8000-000000000474', '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000471', 1, 'Something rude', 'now', 'own_word', 'hidden', 'Rude');

set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000000471';
select expect_refused('a seller does not publish', $$update offer set status = 'live' where id = '00000000-0000-7000-8000-000000000472'$$, 'a person does not decide this in offer');
select expect_refused('a seller does not prove the own right', $$update authority set result = 'passed' where id = '00000000-0000-7000-8000-000000000473'$$, 'a person does not decide this in authority');
select expect_refused('a hidden review does not come back by its author', $$update locality_review set state = 'shown' where id = '00000000-0000-7000-8000-000000000474'$$, 'a person does not decide this in locality_review');
update offer set price_paise = 2 where id = '00000000-0000-7000-8000-000000000472';
select expect('a seller changes the price', (select price_paise = 2 from offer where id = '00000000-0000-7000-8000-000000000472'));
set app.account_id = '00000000-0000-7000-8000-000000000003';
select expect_refused('nobody says yes to calls for the other side', $$update conversation set seller_allows_calls = not seller_allows_calls where id = '00000000-0000-7000-8000-0000000000e1'$$, 'a person does not decide this in conversation');
reset app.account_id;
reset role;
