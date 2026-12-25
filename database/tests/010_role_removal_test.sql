-- Rule tests for 010_role_removal.sql. Run after the 001 to 009 tests.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into account_role (account_id, role) values ('00000000-0000-7000-8000-000000000901', 'support');
set role marketplace_app;
-- Since 020 a query says that it works for the program, or for an administrator.
set app.system = 'on';
delete from account_role where account_id = '00000000-0000-7000-8000-000000000901' and role = 'support';
reset app.system;
reset role;
select expect('the application can take a role away', (select count(*) = 0 from account_role where account_id = '00000000-0000-7000-8000-000000000901' and role = 'support'));
set role marketplace_worker;
select expect_refused('the worker cannot take a role away', $$delete from account_role$$, 'permission denied for table account_role');
reset role;
