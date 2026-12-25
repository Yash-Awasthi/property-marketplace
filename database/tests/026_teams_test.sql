-- Rule tests for 026_teams.sql. Run after the others, which add the sample data.
-- People: ...01 sells d1 and owns the first office, ...2302 is a colleague there, ...03 bought in chat e1
-- with ...01 and owns the second office.
\set ON_ERROR_STOP on
set client_min_messages = notice;

update organisation_member set left_at = null, role = 'member', may_list = true, may_chat = true, may_numbers = false
  where account_id = '00000000-0000-7000-8000-000000002302';
update offer set organisation_id = '00000000-0000-7000-8000-000000002311' where id = '00000000-0000-7000-8000-0000000000d1';
update conversation set organisation_id = '00000000-0000-7000-8000-000000002311' where id = '00000000-0000-7000-8000-0000000000e1';
insert into media (offer_id, kind, state) values ('00000000-0000-7000-8000-0000000000d1', 'photo', 'checking');
insert into verification (account_id, organisation_id, kind, provider) values
  ('00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-000000002311', 'rera_agent', 'document_review');

insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-000000002601', '\x2601', 'New buyer');
insert into conversation (id, offer_id, buyer_id, seller_id) values
  ('00000000-0000-7000-8000-000000002611', '00000000-0000-7000-8000-0000000000d1', '00000000-0000-7000-8000-000000002601', '00000000-0000-7000-8000-000000000001');
select expect('a chat belongs to the office of its offer', (select organisation_id = '00000000-0000-7000-8000-000000002311' from conversation where id = '00000000-0000-7000-8000-000000002611'));

select expect('an office without a checked registration has no public name', office_name('00000000-0000-7000-8000-000000002311') is null);
update verification set result = 'passed', checked_at = now() where organisation_id = '00000000-0000-7000-8000-000000002311';
select expect('with one it has', office_name('00000000-0000-7000-8000-000000002311') = 'First office');

select expect_refused('papers do not move without the program', $$select give_papers('{}', '00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-000000002302')$$, 'papers go only between colleagues');

create function pg_temp.opens() returns text language sql as $$
  select concat_ws(' ',
    case when exists (select 1 from conversation where id = '00000000-0000-7000-8000-0000000000e1') then 'chat' end,
    case when exists (select 1 from message where conversation_id = '00000000-0000-7000-8000-0000000000e1') then 'words' end,
    case when exists (select 1 from lead where conversation_id = '00000000-0000-7000-8000-0000000000e1') then 'lead' end,
    case when exists (select 1 from media where offer_id = '00000000-0000-7000-8000-0000000000d1' and state = 'checking') then 'files' end,
    case when exists (select 1 from verification where organisation_id is not null) then 'registration' end)
$$;
grant execute on function pg_temp.opens() to public;

set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000002302';
select expect('a colleague with both rights sees the listing and its chats', pg_temp.opens() = 'chat words lead files registration');
select expect_refused('a colleague writes only in the own name', $$insert into message (conversation_id, sequence, id, sender_id, kind, body) values ('00000000-0000-7000-8000-0000000000e1', 901, '00000000-0000-7000-8000-000000002621', '00000000-0000-7000-8000-000000000001', 'text', 'Forged')$$, 'new row violates row-level security policy for table "message"');
insert into message (conversation_id, sequence, id, sender_id, kind, body) values ('00000000-0000-7000-8000-0000000000e1', 902, '00000000-0000-7000-8000-000000002622', '00000000-0000-7000-8000-000000002302', 'text', 'I help here');
select expect_refused('nobody gives a listing to another office', $$update offer set organisation_id = '00000000-0000-7000-8000-000000002312' where id = '00000000-0000-7000-8000-0000000000d1'$$, 'new row violates row-level security policy for table "offer"');

set app.account_id = '00000000-0000-7000-8000-000000000003';
select expect('the buyer sees the chat and nothing of the office', pg_temp.opens() = 'chat words');
reset app.account_id;
reset role;

update organisation_member set may_chat = false where account_id = '00000000-0000-7000-8000-000000002302';
set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000002302';
select expect('without the right for chats only the listing opens', pg_temp.opens() = 'files registration');
reset app.account_id;
reset role;

update organisation_member set may_chat = true, may_list = false where account_id = '00000000-0000-7000-8000-000000002302';
set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000002302';
select expect('without the right for listings only the chats open', pg_temp.opens() = 'chat words lead registration');
select expect('numbers need their own right', office_for('numbers') is null);
reset app.account_id;
reset role;

-- Nothing was handed over here, and still nothing opens.
update organisation_member set left_at = now() where organisation_id = '00000000-0000-7000-8000-000000002311';
set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000002302';
select expect('a colleague who left opens nothing', pg_temp.opens() = '');
set app.account_id = '00000000-0000-7000-8000-000000000001';
select expect('nor does the seller who left', pg_temp.opens() = '');
reset app.account_id;
reset role;
