-- Rule tests for 020_row_rules.sql. Run after the others, which add the sample data.
-- People: ...01 is the owner, ...03 is the buyer, ...901 is staff here.
\set ON_ERROR_STOP on
set client_min_messages = notice;

select expect('every table is public, private or for staff', (
  select count(*) = 0 from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
    and coalesce(obj_description(oid, 'pg_class'), '') not in ('public', 'private', 'staff')));
select expect('every table that is not public has row rules', (
  select count(*) = 0 from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
    and obj_description(oid, 'pg_class') <> 'public' and not relrowsecurity));
select expect('a public table has no row rules that hide something', (
  select count(*) = 0 from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
    and obj_description(oid, 'pg_class') = 'public' and relrowsecurity));

delete from saved_search where account_id = '00000000-0000-7000-8000-000000000001';
insert into saved_search (account_id, name, filters) values ('00000000-0000-7000-8000-000000000001', 'Mine', '{}');
insert into account_role (account_id, role) values ('00000000-0000-7000-8000-000000000901', 'support') on conflict do nothing;

set role marketplace_app;
select expect('nobody sees nothing', (select count(*) = 0 from saved_search));

set app.account_id = '00000000-0000-7000-8000-000000000001';
select expect('a person sees their own', (select count(*) = 1 from saved_search));

set app.account_id = '00000000-0000-7000-8000-000000000003';
select expect('another person does not', (select count(*) = 0 from saved_search));
do $$
declare changed int;
begin
  update saved_search set name = 'Taken';
  get diagnostics changed = row_count;
  perform expect('another person changes nothing', changed = 0);
  delete from saved_search;
  get diagnostics changed = row_count;
  perform expect('another person deletes nothing', changed = 0);
end $$;
select expect_refused('nobody writes in the name of another', $$insert into saved_search (account_id, name, filters) values ('00000000-0000-7000-8000-000000000001', 'Forged', '{}')$$, 'new row violates row-level security policy for table "saved_search"');
select expect_refused('nobody makes themself staff', $$insert into account_role (account_id, role) values ('00000000-0000-7000-8000-000000000003', 'admin')$$, 'new row violates row-level security policy for table "account_role"');

set app.account_id = '00000000-0000-7000-8000-000000000901';
select expect('staff do not see private lists either', (select count(*) = 0 from saved_search));
select expect_refused('support does not give roles', $$insert into account_role (account_id, role) values ('00000000-0000-7000-8000-000000000003', 'admin')$$, 'new row violates row-level security policy for table "account_role"');

set app.system = 'on';
select expect('the program sees what its own work needs', (select count(*) >= 1 from saved_search));
reset app.system;
reset app.account_id;
reset role;
set role marketplace_worker;
select expect('the worker sees every row', (select count(*) >= 1 from saved_search));
reset role;
