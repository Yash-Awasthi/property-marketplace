-- Evidence, legal duties and protection of contact details. Requires 001 to 007.

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_role where account_id = current_account() and role = 'admin')
$$;

-- Contact details -----------------------------------------------------------
-- The API may write contacts but not list them. A new column of account needs its own grant here or later.

revoke select on account from marketplace_app;
grant select (id, display_name, language, status, adult_confirmed_at, created_at, deleted_at, quiet_from, quiet_to)
  on account to marketplace_app;

create function account_by_contact(hashes bytea[]) returns uuid
language sql stable security definer set search_path = public as $$
  select id from account where phone_hash = any(hashes) or email_hash = any(hashes) limit 1
$$;

create function own_contact() returns table (phone bytea, email bytea)
language sql stable security definer set search_path = public as $$
  select phone_encrypted, email_encrypted from account where id = current_account()
$$;

-- Security log --------------------------------------------------------------

create table security_event (
  id          bigint generated always as identity primary key,
  kind        text not null,
  account_id  uuid,
  address     text check (length(address) <= 60),
  device      text check (length(device) <= 200),
  details     jsonb not null default '{}',
  recorded_at timestamptz not null default now()
);
create index security_event_account on security_event (account_id, recorded_at desc);
create index security_event_time on security_event (recorded_at);
create trigger security_event_fixed before update on security_event for each row execute function refuse_change();

alter table security_event enable row level security;
create policy anyone_adds on security_event for insert to marketplace_app with check (true);
create policy admin_reads on security_event for select to marketplace_app using (is_admin());
create policy worker_all on security_event to marketplace_worker using (true) with check (true);

-- Orders from courts and authorities -----------------------------------------

create table legal_order (
  id           uuid primary key default uuidv7(),
  number       bigint generated always as identity unique,
  kind         text not null check (kind in ('court', 'government', 'police', 'regulator')),
  authority    text not null check (length(authority) between 3 and 200),
  reference    text not null check (length(reference) between 1 and 200),
  demand       text not null check (length(demand) between 5 and 5000),
  subject_type text not null check (subject_type in ('offer', 'media', 'property', 'account', 'conversation', 'other')),
  subject_id   uuid,
  secret       boolean not null default false,
  received_at  timestamptz not null,
  due_at       timestamptz not null,
  recorded_by  uuid not null references account(id),
  action       text check (action in ('removed', 'information_given', 'kept_safe', 'refused')),
  outcome      text,
  decided_by   uuid references account(id),
  decided_at   timestamptz,
  escalated_at timestamptz,
  created_at   timestamptz not null default now(),
  check (due_at > received_at),
  check (subject_type = 'other' or subject_id is not null),
  check ((action is null) = (decided_at is null) and (action is null) = (decided_by is null) and (action is null) = (outcome is null))
);
create index legal_order_open on legal_order (due_at) where decided_at is null;

create table legal_hold (
  order_id    uuid not null references legal_order(id),
  account_id  uuid not null references account(id),
  created_at  timestamptz not null default now(),
  released_at timestamptz,
  released_by uuid references account(id),
  primary key (order_id, account_id),
  check ((released_at is null) = (released_by is null))
);
create index legal_hold_active on legal_hold (account_id) where released_at is null;

-- Tells the program to keep something without telling it why.
create function is_held(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from legal_hold where account_id = target and released_at is null)
$$;

-- Row rules hide a chat from reviewers. An order needs only its two members.
create function members_of(target uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select unnest(array[buyer_id, seller_id]) from conversation where id = target and is_reviewer()
$$;

-- Numbers only, for the people on call.
create function open_orders() returns table (near int, late int)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where now() >= received_at + (due_at - received_at) * 0.75)::int,
    count(*) filter (where now() >= due_at)::int
  from legal_order where decided_at is null
$$;

alter table legal_order enable row level security;
alter table legal_hold  enable row level security;
create policy reviewers on legal_order to marketplace_app using (is_reviewer()) with check (is_reviewer());
create policy reviewers on legal_hold  to marketplace_app using (is_reviewer()) with check (is_reviewer());
create policy worker_all on legal_order to marketplace_worker using (true) with check (true);
create policy worker_all on legal_hold  to marketplace_worker using (true) with check (true);

-- Incidents with personal data ------------------------------------------------

create table data_incident (
  id                uuid primary key default uuidv7(),
  number            bigint generated always as identity unique,
  title             text not null check (length(title) between 5 and 200),
  what_happened     text not null check (length(what_happened) between 5 and 10000),
  severity          text not null check (severity in ('low', 'medium', 'high')),
  personal_data     boolean not null,
  noticed_at        timestamptz not null,
  cert_in_due       timestamptz not null,
  cert_in_told_at   timestamptz,
  cert_in_reference text,
  board_due         timestamptz not null,
  board_told_at     timestamptz,
  board_report_at   timestamptz,
  board_reference   text,
  message_en        text check (length(message_en) between 20 and 5000),
  message_hi        text check (length(message_hi) between 20 and 5000),
  tell_people_at    timestamptz,
  escalated_for     text[] not null default '{}',
  opened_by         uuid not null references account(id),
  closed_at         timestamptz,
  lessons           text,
  created_at        timestamptz not null default now(),
  check (tell_people_at is null or (message_en is not null and message_hi is not null)),
  check (closed_at is null or lessons is not null)
);

create table data_incident_person (
  incident_id uuid not null references data_incident(id),
  account_id  uuid not null references account(id),
  told_at     timestamptz,
  primary key (incident_id, account_id)
);
create index data_incident_untold on data_incident_person (incident_id) where told_at is null;

alter table data_incident        enable row level security;
alter table data_incident_person enable row level security;
create policy admins on data_incident        to marketplace_app using (is_admin()) with check (is_admin());
create policy admins on data_incident_person to marketplace_app using (is_admin()) with check (is_admin());
create policy worker_all on data_incident        to marketplace_worker using (true) with check (true);
create policy worker_all on data_incident_person to marketplace_worker using (true) with check (true);

-- An affected person reads the message written for them, and nothing else about the incident.
create function my_incidents()
returns table (number bigint, noticed_at timestamptz, told_at timestamptz, message_en text, message_hi text)
language sql stable security definer set search_path = public as $$
  select i.number, i.noticed_at, p.told_at, i.message_en, i.message_hi
  from data_incident_person p join data_incident i on i.id = p.incident_id
  where p.account_id = current_account() and p.told_at is not null
  order by p.told_at desc
$$;

create function open_incidents() returns table (near int)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where
      (cert_in_told_at is null and now() >= noticed_at + (cert_in_due - noticed_at) * 0.75)
      or (personal_data and board_report_at is null and now() >= noticed_at + (board_due - noticed_at) * 0.75))::int
  from data_incident where closed_at is null
$$;

-- Nominee -------------------------------------------------------------------

create table nominee (
  account_id        uuid primary key references account(id),
  name              text not null check (length(trim(name)) between 1 and 80),
  relation          text not null check (length(trim(relation)) between 1 and 60),
  contact_encrypted bytea not null,
  updated_at        timestamptz not null default now()
);
alter table nominee enable row level security;
create policy own_nominee on nominee to marketplace_app
  using (account_id = current_account()) with check (account_id = current_account());
create policy worker_all on nominee to marketplace_worker using (true) with check (true);

create function nominee_of(target uuid) returns table (name text, relation text, contact bytea, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select n.name, n.relation, n.contact_encrypted, n.updated_at from nominee n
  where n.account_id = target
    and exists (select 1 from account_role where account_id = current_account() and role in ('support', 'admin'))
$$;

-- Sending and running -------------------------------------------------------

alter table notification add column attempts int not null default 0;
alter table notification add column next_try_at timestamptz;

create table system_run (
  name    text primary key,
  ran_at  timestamptz not null default now(),
  details jsonb not null default '{}'
);

-- Database access -----------------------------------------------------------

grant insert, select on security_event to marketplace_app;
grant insert, select, delete on security_event to marketplace_worker;
grant select, insert, update on legal_order, legal_hold, data_incident, data_incident_person
  to marketplace_app, marketplace_worker;
grant select, insert, update, delete on nominee to marketplace_app, marketplace_worker;
grant select on system_run to marketplace_app;
grant select, insert, update on system_run to marketplace_worker;
grant usage on all sequences in schema public to marketplace_app, marketplace_worker;

revoke execute on function
  account_by_contact(bytea[]), own_contact(), is_held(uuid), my_incidents(), nominee_of(uuid), is_admin(),
  members_of(uuid), open_orders(), open_incidents() from public;
grant execute on function
  account_by_contact(bytea[]), own_contact(), is_held(uuid), my_incidents(), nominee_of(uuid), is_admin(),
  members_of(uuid), open_orders(), open_incidents()
  to marketplace_app;
grant execute on function is_held(uuid), is_admin(), open_orders(), open_incidents() to marketplace_worker;
