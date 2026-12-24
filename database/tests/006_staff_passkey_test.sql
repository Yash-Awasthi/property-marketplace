-- Rule tests for 006_staff_passkey.sql. Run after the 001 to 005 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into session (account_id, token_hash, expires_at) values ('00000000-0000-7000-8000-000000000002', '\x0601', now() + interval '1 day');
select expect('a session is not a passkey session unless said', (select not with_passkey from session where token_hash = '\x0601'));
select expect_refused('a session always says how it began', $$update session set with_passkey = null where token_hash = '\x0601'$$, 'column "with_passkey"');
