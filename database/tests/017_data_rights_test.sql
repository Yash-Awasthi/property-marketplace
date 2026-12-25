-- Rule tests for 017_data_rights.sql. Run after the 001 to 016 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into account (id, phone_hash, display_name, delete_after) values
  ('00000000-0000-7000-8000-000000001701', '\x1701', 'Came back', now() + interval '10 days'),
  ('00000000-0000-7000-8000-000000001702', '\x1702', 'Stayed away', now() + interval '10 days'),
  ('00000000-0000-7000-8000-000000001703', '\x1703', 'Too late', now() - interval '1 minute');
insert into session (account_id, token_hash, expires_at) values
  ('00000000-0000-7000-8000-000000001701', '\x1701', now() + interval '1 day'),
  ('00000000-0000-7000-8000-000000001703', '\x1703', now() + interval '1 day');
select expect('signing in keeps an account that was to be deleted', (
  select delete_after is null from account where id = '00000000-0000-7000-8000-000000001701'));
select expect('nobody else is kept by it', (
  select delete_after is not null from account where id = '00000000-0000-7000-8000-000000001702'));
select expect('after the last day signing in changes nothing', (
  select delete_after is not null from account where id = '00000000-0000-7000-8000-000000001703'));
select expect('the website cannot call the rule by itself',
  not has_function_privilege('marketplace_app', 'keep_account()', 'execute'));
