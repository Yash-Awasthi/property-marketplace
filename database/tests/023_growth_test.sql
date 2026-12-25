-- Rule tests for 023_growth.sql. Run after the others, which add the sample data.
-- People: ...01 sells d1, ...02 sells d2, ...03 bought in chat e1 with ...01, ...901 is staff here.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into project_unit_type (id, offer_id, name, carpet_sqft, price_paise, price_on, units_total, units_left, left_on)
  values ('00000000-0000-7000-8000-000000002301', '00000000-0000-7000-8000-0000000000d1', '2 BHK, tower A', 700, 450000000, now(), 40, 12, now());
select expect_error('no price of a unit type without its date', $$insert into project_unit_type (offer_id, name, carpet_sqft, price_paise) values ('00000000-0000-7000-8000-0000000000d1', '3 BHK', 900, 1)$$);
select expect_error('no number left without its date', $$insert into project_unit_type (offer_id, name, carpet_sqft, units_left) values ('00000000-0000-7000-8000-0000000000d1', '3 BHK', 900, 1)$$);
select expect_error('not more left than there are', $$insert into project_unit_type (offer_id, name, carpet_sqft, units_total, units_left, left_on) values ('00000000-0000-7000-8000-0000000000d1', '3 BHK', 900, 5, 6, now())$$);
select expect_error('built-up is not smaller than carpet', $$insert into project_unit_type (offer_id, name, carpet_sqft, built_up_sqft) values ('00000000-0000-7000-8000-0000000000d1', '3 BHK', 900, 800)$$);
select expect_error('a plot is not a unit of a project', $$update property set project_id = '00000000-0000-7000-8000-0000000000c2' where id = '00000000-0000-7000-8000-0000000000c1'$$);

insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-000000002302', '\x2302', 'Colleague');
insert into organisation (id, name, kind, created_by) values
  ('00000000-0000-7000-8000-000000002311', 'First office', 'broker', '00000000-0000-7000-8000-000000000001'),
  ('00000000-0000-7000-8000-000000002312', 'Second office', 'broker', '00000000-0000-7000-8000-000000000003');
insert into organisation_member (organisation_id, account_id, role) values
  ('00000000-0000-7000-8000-000000002311', '00000000-0000-7000-8000-000000000001', 'owner'),
  ('00000000-0000-7000-8000-000000002311', '00000000-0000-7000-8000-000000002302', 'member'),
  ('00000000-0000-7000-8000-000000002312', '00000000-0000-7000-8000-000000000003', 'owner');
select expect_error('nobody works in two offices', $$insert into organisation_member (organisation_id, account_id, role) values ('00000000-0000-7000-8000-000000002312', '00000000-0000-7000-8000-000000000001', 'member')$$);
insert into organisation_invite (organisation_id, contact_hash, role, invited_by, ends_at)
  values ('00000000-0000-7000-8000-000000002311', '\x23', 'member', '00000000-0000-7000-8000-000000000001', now() + interval '7 days');
select expect_error('one open invitation for a contact', $$insert into organisation_invite (organisation_id, contact_hash, role, invited_by, ends_at) values ('00000000-0000-7000-8000-000000002311', '\x23', 'member', '00000000-0000-7000-8000-000000000001', now())$$);

insert into listing_import (id, account_id, file_name, file_hash, state, rows_total)
  values ('00000000-0000-7000-8000-000000002321', '00000000-0000-7000-8000-000000000001', 'a.csv', '\x01', 'done', 1);
insert into listing_import_row (import_id, line, facts) values ('00000000-0000-7000-8000-000000002321', 1, '{}');
select expect_error('the same file is not brought in twice', $$insert into listing_import (account_id, file_name, file_hash, state, rows_total) values ('00000000-0000-7000-8000-000000000001', 'b.csv', '\x01', 'running', 1)$$);
update listing_import set state = 'undone' where id = '00000000-0000-7000-8000-000000002321';
insert into listing_import (account_id, file_name, file_hash, state, rows_total)
  values ('00000000-0000-7000-8000-000000000001', 'a.csv', '\x01', 'running', 1);
select expect('after it was taken back it may come again', (select count(*) = 2 from listing_import));

insert into lead (conversation_id) values ('00000000-0000-7000-8000-0000000000e1');
insert into lead_note (conversation_id, author_id, body) values ('00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-000000000001', 'Asks for a lower price');
select expect_error('only a closed enquiry has a reason', $$update lead set closed_reason = 'sold' where conversation_id = '00000000-0000-7000-8000-0000000000e1'$$);

insert into locality_review (id, locality_id, author_id, water, body, lives, known_by) values
  ('00000000-0000-7000-8000-000000002331', '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000001', 4, 'Water comes twice a day.', 'now', 'own_word');
insert into locality_review (locality_id, author_id, noise, body, lives, known_by, state) values
  ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000003', 2, 'Trucks pass at night.', 'before', 'own_word', 'waiting');
select expect_error('one review of a place from one person', $$insert into locality_review (locality_id, author_id, water, body, lives, known_by) values ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000001', 1, 'A second opinion here.', 'now', 'own_word')$$);
select expect_error('a review rates something', $$insert into locality_review (locality_id, author_id, body, lives, known_by) values ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000002', 'Nothing is rated here.', 'now', 'own_word')$$);
select expect_error('a hidden review has a reason', $$update locality_review set state = 'hidden'$$);
select expect_error('the second look is by another person', $$insert into verification (account_id, kind, checked_by, second_by) values ('00000000-0000-7000-8000-000000000001', 'identity', '00000000-0000-7000-8000-000000000901', '00000000-0000-7000-8000-000000000901')$$);
select expect_error('a travel time is not asked for an exact address', $$insert into travel_time (spot, place_id, way, minutes, metres, supplier, ends_at) values ('Lane 3, Shankar Nagar', '00000000-0000-7000-8000-0000000000b1', 'car', 1, 1, 'x', now())$$);

set role marketplace_app;
select expect('without a person no office is seen', (select count(*) = 0 from organisation));
set app.account_id = '00000000-0000-7000-8000-000000000001';
select expect('a seller sees the enquiry and its notes', (select count(*) = 1 from lead) and (select count(*) = 1 from lead_note));
select expect('a member sees only the own office', (select array_agg(name) = array['First office'] from organisation) and (select count(*) = 2 from organisation_member));
select expect('a review that waits is seen by its author only', (select count(*) = 1 from locality_review));
select expect('an import is seen by who made it', (select count(*) = 2 from listing_import));
select expect_refused('nobody makes themself an office', $$insert into organisation (name, kind, created_by) values ('Forged', 'broker', '00000000-0000-7000-8000-000000000001')$$, 'new row violates row-level security policy for table "organisation"');
select expect_refused('nobody writes unit types of another seller', $$insert into project_unit_type (offer_id, name, carpet_sqft) values ('00000000-0000-7000-8000-0000000000d2', 'Forged', 500)$$, 'new row violates row-level security policy for table "project_unit_type"');

set app.account_id = '00000000-0000-7000-8000-000000000003';
select expect('the buyer never sees how the seller sorts them', (select count(*) = 0 from lead) and (select count(*) = 0 from lead_note));
select expect('nor what others brought in', (select count(*) = 0 from listing_import) and (select count(*) = 0 from listing_import_row));
select expect('the own review that waits is there', (select count(*) = 2 from locality_review));
select expect('staff tables are closed', (select count(*) = 0 from register_look) and (select count(*) = 0 from travel_time));
reset app.account_id;
reset role;

update organisation_member set left_at = now() where account_id = '00000000-0000-7000-8000-000000002302';
set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000002302';
select expect('who left the office sees nothing of it', (select count(*) = 0 from organisation) and my_office() is null);
reset app.account_id;
reset role;
