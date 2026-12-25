-- The two logs that only grow are split by month. An old month is then dropped at once instead of row by row,
-- and new rows go into small indexes. Nobody reaches a part directly: the rules of the whole table hold.

create schema parts;
revoke all on schema parts from public;

alter table audit_event rename to audit_event_old;
alter table security_event rename to security_event_old;
alter sequence audit_event_id_seq rename to audit_event_old_id_seq;
alter sequence security_event_id_seq rename to security_event_old_id_seq;
drop index audit_subject, security_event_account, security_event_time;
alter table audit_event_old drop constraint audit_event_pkey;
alter table security_event_old drop constraint security_event_pkey;

create table audit_event (
  id           bigint generated always as identity,
  actor_id     uuid,
  action       text not null,
  subject_type text not null,
  subject_id   uuid,
  reason       text,
  details      jsonb not null default '{}',
  recorded_at  timestamptz not null default now(),
  primary key (id, recorded_at)
) partition by range (recorded_at);
create table security_event (
  id          bigint generated always as identity,
  account_id  uuid,
  kind        text not null,
  address     text check (length(address) <= 60),
  device      text check (length(device) <= 200),
  details     jsonb not null default '{}',
  recorded_at timestamptz not null default now(),
  primary key (id, recorded_at)
) partition by range (recorded_at);
create table parts.audit_event_rest partition of audit_event default;
create table parts.security_event_rest partition of security_event default;

-- Makes the months that are missing, from `first` until two years ahead, and drops months that retention
-- emptied. A month that already has rows in the rest stays there.
create function make_month_parts(first date default null) returns int
language plpgsql security definer set search_path = public set timezone = 'UTC' set lock_timeout = '3s' as $$
declare
  whole text;
  month timestamptz;
  part text;
  used boolean;
  made int := 0;
begin
  foreach whole in array array['audit_event', 'security_event'] loop
    for month in select generate_series(date_trunc('month', coalesce(first, current_date)::timestamptz),
      date_trunc('month', now()) + interval '24 months', interval '1 month')
    loop
      part := whole || to_char(month, '_YYYY_MM');
      if to_regclass('parts.' || part) is null then
        execute format('select exists (select 1 from parts.%I where recorded_at >= $1 and recorded_at < $1 + interval ''1 month'')', whole || '_rest')
          into used using month;
        if not used then
          execute format('create table parts.%I partition of %I for values from (%L) to (%L)', part, whole, month, month + interval '1 month');
          made := made + 1;
        end if;
      end if;
    end loop;
    for part in select c.relname from pg_class c where c.relnamespace = 'parts'::regnamespace and c.relkind = 'r'
      and c.relname like whole || '\_2%' and c.relname < whole || to_char(now() - interval '2 months', '_YYYY_MM')
    loop
      execute format('select exists (select 1 from parts.%I)', part) into used;
      if not used then execute format('drop table parts.%I', part); end if;
    end loop;
  end loop;
  return made;
end $$;
revoke execute on function make_month_parts(date) from public;
grant execute on function make_month_parts(date) to marketplace_worker;

select make_month_parts((select least(
  (select min(recorded_at) from audit_event_old), (select min(recorded_at) from security_event_old), now())::date));

insert into audit_event overriding system value
  select id, actor_id, action, subject_type, subject_id, reason, details, recorded_at from audit_event_old;
insert into security_event overriding system value
  select id, account_id, kind, address, device, details, recorded_at from security_event_old;
select setval('audit_event_id_seq', greatest((select max(id) from audit_event), 1), (select count(*) > 0 from audit_event));
select setval('security_event_id_seq', greatest((select max(id) from security_event), 1), (select count(*) > 0 from security_event));
drop table audit_event_old, security_event_old;

create index audit_subject on audit_event (subject_type, subject_id, recorded_at desc);
create index security_event_account on security_event (account_id, recorded_at desc);
create index security_event_time on security_event (recorded_at);

-- A part speaks with the name of the whole table.
create or replace function refuse_change() returns trigger language plpgsql as $$
declare
  whole_name text := regexp_replace(tg_table_name, case when tg_table_schema = 'parts' then '_(\d{4}_\d{2}|rest)$' else '^$' end, '');
begin
  if current_setting('app.retention', true) = 'on' then
    return coalesce(new, old);
  end if;
  raise exception '% is append-only', whole_name using errcode = 'restrict_violation';
end $$;

create trigger audit_event_append_only before update or delete on audit_event for each row execute function refuse_change();
create trigger security_event_fixed before update on security_event for each row execute function refuse_change();

alter table audit_event enable row level security;
alter table security_event enable row level security;
create policy anyone_adds on audit_event for insert to marketplace_app with check (true);
create policy worker_all on audit_event to marketplace_worker using (true) with check (true);
create policy system_all on audit_event to marketplace_app
  using ((select acting_system())) with check ((select acting_system()));
create policy staff_all on audit_event to marketplace_app using ((select is_staff())) with check ((select is_staff()));
create policy anyone_adds on security_event for insert to marketplace_app with check (true);
create policy admin_reads on security_event for select to marketplace_app using (is_admin());
create policy worker_all on security_event to marketplace_worker using (true) with check (true);

grant select, insert on audit_event to marketplace_app, marketplace_worker;
grant select, insert on security_event to marketplace_app, marketplace_worker;
grant delete on security_event to marketplace_worker;
grant usage on sequence audit_event_id_seq, security_event_id_seq to marketplace_app, marketplace_worker;
comment on table audit_event is 'staff';
comment on table security_event is 'staff';

-- How far each copy of the database is. The view behind it shows a plain login nothing.
create function copy_positions() returns table (replay_lsn pg_lsn)
language sql security definer set search_path = pg_catalog as $$ select r.replay_lsn from pg_stat_replication r where r.state = 'streaming' $$;
revoke execute on function copy_positions() from public;
grant execute on function copy_positions() to marketplace_worker;
