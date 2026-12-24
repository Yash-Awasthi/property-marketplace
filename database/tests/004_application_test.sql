-- Rule tests for 004_application.sql. Run after the 001, 002 and 003 tests.
-- People: ...01 is the owner, ...02 is a reviewer, ...03 is the buyer, ...401 is in nothing.
\set ON_ERROR_STOP on
set client_min_messages = notice;

-- Like expect_error, but a refusal for any other reason does not count.
create function expect_refused(label text, statement text, reason text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if position(reason in sqlerrm) = 0 then raise exception 'REFUSED FOR ANOTHER REASON: % [%]', label, sqlerrm; end if;
    raise notice 'ok: % [%]', label, sqlerrm;
    return;
  end;
  raise exception 'NOT ENFORCED: %', label;
end $$;

insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-000000000401', '\x0401', 'Outsider');

select expect_refused('quiet hours start within the day', $$update account set quiet_from = 24 where id = '00000000-0000-7000-8000-000000000401'$$, 'account_quiet_from_check');
select expect_refused('quiet hours end within the day', $$update account set quiet_to = -1 where id = '00000000-0000-7000-8000-000000000401'$$, 'account_quiet_to_check');
select expect_refused('a check names a real paper', $$insert into verification (account_id, kind, provider, document_id) values ('00000000-0000-7000-8000-000000000401', 'identity', 'x', uuidv7())$$, 'verification_document_id_fkey');
select expect_refused('a check is done by a real person', $$insert into verification (account_id, kind, provider, checked_by) values ('00000000-0000-7000-8000-000000000401', 'identity', 'x', uuidv7())$$, 'verification_checked_by_fkey');

insert into passkey_challenge values ('c1', null, now());
select expect('a passkey question can be asked before sign-in', (select count(*) = 1 from passkey_challenge where challenge = 'c1' and account_id is null));
select expect_refused('a passkey question is asked once', $$insert into passkey_challenge values ('c1', null, now())$$, 'passkey_challenge_pkey');
select expect_refused('a passkey question is for a real person', $$insert into passkey_challenge values ('c2', uuidv7(), now())$$, 'passkey_challenge_account_id_fkey');

insert into push_subscription (endpoint, account_id, keys) values ('e1', '00000000-0000-7000-8000-000000000003', '{}');
select expect_refused('a browser is subscribed once', $$insert into push_subscription (endpoint, account_id, keys) values ('e1', '00000000-0000-7000-8000-000000000401', '{}')$$, 'push_subscription_pkey');
select expect_refused('a subscription belongs to someone', $$insert into push_subscription (endpoint, keys) values ('e2', '{}')$$, 'column "account_id"');
select expect_refused('a subscription belongs to a real person', $$insert into push_subscription (endpoint, account_id, keys) values ('e3', uuidv7(), '{}')$$, 'push_subscription_account_id_fkey');

select expect_refused('a place has a size', $$update locality set radius_km = 0 where id = '00000000-0000-7000-8000-0000000000b1'$$, 'locality_radius_km_check');
insert into state_interest (account_id, state_code) values ('00000000-0000-7000-8000-000000000003', 'KL');
select expect_refused('interest in a state is kept once', $$insert into state_interest (account_id, state_code) values ('00000000-0000-7000-8000-000000000003', 'KL')$$, 'state_interest_pkey');
select expect_refused('interest comes from a real person', $$insert into state_interest (account_id, state_code) values (uuidv7(), 'KL')$$, 'state_interest_account_id_fkey');

select expect_refused('a flat number stays short', $$update property set private_unit = repeat('1', 61) where id = '00000000-0000-7000-8000-0000000000c1'$$, 'property_private_unit_check');
select expect_refused('nobody decides their own correction', $$insert into property_correction (property_id, requested_by, proposed, reason, decided_by) values ('00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-000000000001', '{}', 'x', '00000000-0000-7000-8000-000000000001')$$, 'property_correction_check');
select expect_refused('a correction is for a real property', $$insert into property_correction (property_id, requested_by, proposed, reason) values (uuidv7(), '00000000-0000-7000-8000-000000000001', '{}', 'x')$$, 'property_correction_property_id_fkey');
select expect_refused('tribal land is yes, no or unknown', $$update offer set tribal_land = 'maybe' where id = '00000000-0000-7000-8000-0000000000d1'$$, 'offer_tribal_land_check');

insert into offer_check (offer_id, kind) values ('00000000-0000-7000-8000-0000000000d1', 'identity');
select expect_refused('only known checks are kept', $$insert into offer_check (offer_id, kind) values ('00000000-0000-7000-8000-0000000000d1', 'colour')$$, 'offer_check_kind_check');
select expect_refused('each check is kept once for an offer', $$insert into offer_check (offer_id, kind) values ('00000000-0000-7000-8000-0000000000d1', 'identity')$$, 'offer_check_pkey');
select expect_refused('a check is for a real offer', $$insert into offer_check (offer_id, kind) values (uuidv7(), 'identity')$$, 'offer_check_offer_id_fkey');
insert into offer_day (offer_id) values ('00000000-0000-7000-8000-0000000000d1');
select expect_refused('one count for each offer and day', $$insert into offer_day (offer_id) values ('00000000-0000-7000-8000-0000000000d1')$$, 'offer_day_pkey');

select expect_refused('a file cannot have less than nothing uploaded', $$insert into media (offer_id, kind, uploaded_bytes) values ('00000000-0000-7000-8000-0000000000d1', 'photo', -1)$$, 'media_uploaded_bytes_check');
select expect_refused('a photo label stays short', $$insert into media (offer_id, kind, label) values ('00000000-0000-7000-8000-0000000000d1', 'photo', repeat('a', 61))$$, 'media_label_check');
select expect_refused('a paper cannot have less than nothing uploaded', $$insert into document (account_id, kind, storage_key, uploaded_bytes) values ('00000000-0000-7000-8000-000000000001', 'title', 'k401', -1)$$, 'document_uploaded_bytes_check');
select expect_refused('a paper cannot have a size below nothing', $$insert into document (account_id, kind, storage_key, bytes) values ('00000000-0000-7000-8000-000000000001', 'title', 'k402', -1)$$, 'document_bytes_check');
select expect_refused('a decision names a real person', $$update complaint set decided_by = uuidv7() where id = '00000000-0000-7000-8000-000000000201'$$, 'complaint_decided_by_fkey');

insert into document (id, account_id, kind, storage_key) values ('00000000-0000-7000-8000-000000000411', '00000000-0000-7000-8000-000000000001', 'title', 'k411');
insert into visit (id, conversation_id, starts_at, status, proposed_by) values ('00000000-0000-7000-8000-000000000421', '00000000-0000-7000-8000-0000000000e1', now(), 'confirmed', '00000000-0000-7000-8000-000000000003');
insert into visit_share (visit_id, account_id, token_hash, expires_at) values
  ('00000000-0000-7000-8000-000000000421', '00000000-0000-7000-8000-000000000003', '\x41', now() + interval '1 day'),
  ('00000000-0000-7000-8000-000000000421', '00000000-0000-7000-8000-000000000003', '\x42', now() - interval '1 minute'),
  ('00000000-0000-7000-8000-000000000102', '00000000-0000-7000-8000-000000000003', '\x43', now() + interval '1 day');

set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000003', false);
select set_document_end('00000000-0000-7000-8000-000000000411', 30);
reset role;
select expect('an ordinary account cannot end a paper', (select delete_after is null from document where id = '00000000-0000-7000-8000-000000000411'));
set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000002', false);
select set_document_end('00000000-0000-7000-8000-000000000411', 30);
reset role;
select expect('a reviewer starts the countdown', (select delete_after > now() + interval '29 days' from document where id = '00000000-0000-7000-8000-000000000411'));

set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000401', false);
select expect('an outsider takes no order number', next_message('00000000-0000-7000-8000-0000000000e1') is null);
select set_config('app.account_id', '00000000-0000-7000-8000-000000000003', false);
select expect('a member takes the next order number', next_message('00000000-0000-7000-8000-0000000000e1') = 1);
select expect('order numbers grow one at a time', next_message('00000000-0000-7000-8000-0000000000e1') = 2);
select expect('a safety link shows the confirmed visit', (select count(*) = 1 and bool_and(first_name = 'Owner' and address = 'Plot 1, Tekari, Raipur') from shared_visit('\x41')));
select expect('an old safety link shows nothing', (select count(*) = 0 from shared_visit('\x42')));
select expect('a visit that is not confirmed shows nothing', (select count(*) = 0 from shared_visit('\x43')));
select expect('the application numbers invoices', nextval('invoice_number') > 0);
reset role;

select expect('only the worker removes papers, notices and sessions', (select bool_and(not has_table_privilege('marketplace_app', name, 'delete') and has_table_privilege('marketplace_worker', name, 'delete')) from unnest(array['document', 'notification', 'session']) as name));
select expect('both may remove temporary rows', (select bool_and(has_table_privilege('marketplace_app', name, 'delete') and has_table_privilege('marketplace_worker', name, 'delete')) from unnest(array['media', 'rate_limit', 'visit_share', 'passkey_challenge', 'push_subscription', 'offer_check']) as name));
