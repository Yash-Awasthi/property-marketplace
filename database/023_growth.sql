-- Tables and columns for stage 6. Only additions, so the release before this one goes on working.

-- Projects -------------------------------------------------------------------

-- What a builder sells inside a project. No price and no number of flats left without its date.
create table project_unit_type (
  id            uuid primary key default uuidv7(),
  offer_id      uuid not null references offer(id),
  name          text not null check (length(trim(name)) between 1 and 60),
  bedrooms      int check (bedrooms between 0 and 50),
  carpet_sqft   numeric(12, 2) not null check (carpet_sqft > 0),
  built_up_sqft numeric(12, 2) check (built_up_sqft >= carpet_sqft),
  price_paise   bigint check (price_paise > 0),
  price_on      timestamptz,
  units_total   int check (units_total > 0),
  units_left    int check (units_left between 0 and coalesce(units_total, units_left)),
  left_on       timestamptz,
  plan_media_id uuid references media(id) on delete set null,
  position      int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (offer_id, name),
  check ((price_paise is null) = (price_on is null)),
  check ((units_left is null) = (left_on is null))
);

create table project_progress (
  id          uuid primary key default uuidv7(),
  offer_id    uuid not null references offer(id),
  stage       text not null check (stage in ('planned', 'foundation', 'structure', 'finishing', 'ready')),
  percent     int check (percent between 0 and 100),
  note        text check (length(note) <= 1000),
  happened_on date not null,
  created_at  timestamptz not null default now()
);
create index project_progress_newest on project_progress (offer_id, happened_on desc, id desc);
alter table media add column progress_id uuid references project_progress(id) on delete set null;
create index media_progress on media (progress_id) where progress_id is not null;

-- A project can have several registrations, one for each phase. Whether one was checked is in verification.
create table project_registration (
  id        uuid primary key default uuidv7(),
  offer_id  uuid not null references offer(id),
  number    text not null check (length(trim(number)) between 4 and 60),
  covers    text check (length(covers) <= 120),
  ends_on   date,
  created_at timestamptz not null default now(),
  unique (offer_id, number)
);

-- A flat inside a project that is on the site too.
alter table property add column project_id uuid references property(id);
alter table property add constraint only_units_are_in_a_project
  check (project_id is null or (type in ('flat', 'commercial_unit') and project_id <> id));
create index property_project on property (project_id) where project_id is not null;

-- Shops and offices ----------------------------------------------------------

-- The areas, power, lifts and the rest are facts of the property (details). These two belong to the lease.
alter table offer add column lock_in_months int check (lock_in_months between 0 and 600);
alter table offer add column yearly_increase_percent numeric(5, 2) check (yearly_increase_percent between 0 and 100);

-- Offices --------------------------------------------------------------------

create table organisation (
  id         uuid primary key default uuidv7(),
  name       text not null check (length(trim(name)) between 2 and 120),
  kind       text not null check (kind in ('broker', 'builder', 'company')),
  created_by uuid not null references account(id),
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);

create table organisation_member (
  organisation_id uuid not null references organisation(id),
  account_id      uuid not null references account(id),
  role            text not null check (role in ('owner', 'manager', 'member')),
  -- What a plain member may do. Owners and managers may do all of it.
  may_list        boolean not null default true,
  may_chat        boolean not null default true,
  may_numbers     boolean not null default false,
  added_by        uuid references account(id),
  joined_at       timestamptz not null default now(),
  left_at         timestamptz,
  primary key (organisation_id, account_id)
);
create unique index one_office_at_a_time on organisation_member (account_id) where left_at is null;

create table organisation_invite (
  id              uuid primary key default uuidv7(),
  organisation_id uuid not null references organisation(id),
  contact_hash    bytea not null,
  role            text not null check (role in ('manager', 'member')),
  may_list        boolean not null default true,
  may_chat        boolean not null default true,
  may_numbers     boolean not null default false,
  invited_by      uuid not null references account(id),
  created_at      timestamptz not null default now(),
  ends_at         timestamptz not null,
  answered_at     timestamptz,
  accepted_by     uuid references account(id),
  check (accepted_by is null or answered_at is not null)
);
create unique index one_open_invite on organisation_invite (organisation_id, contact_hash) where answered_at is null;
create index organisation_invite_contact on organisation_invite (contact_hash) where answered_at is null;

-- The registration, the listing and its chats belong to the office, not to the person who left.
alter table verification add column organisation_id uuid references organisation(id);
alter table offer add column organisation_id uuid references organisation(id);
alter table conversation add column organisation_id uuid references organisation(id);
create index verification_organisation on verification (organisation_id) where organisation_id is not null;
create index offer_organisation on offer (organisation_id) where organisation_id is not null;
create index conversation_organisation on conversation (organisation_id, last_message_at desc) where organisation_id is not null;

-- Many listings at once ------------------------------------------------------

create table listing_import (
  id              uuid primary key default uuidv7(),
  account_id      uuid not null references account(id),
  organisation_id uuid references organisation(id),
  file_name       text not null check (length(file_name) <= 200),
  file_hash       bytea not null,
  -- The pictures of the rows, in one archive.
  archive_key     text,
  state           text not null default 'checked' check (state in ('checked', 'running', 'done', 'failed', 'undone')),
  rows_total      int not null check (rows_total >= 0),
  rows_wrong      int not null default 0 check (rows_wrong between 0 and rows_total),
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  undone_at       timestamptz
);
create index listing_import_of on listing_import (account_id, created_at desc);
-- The same file is not brought in twice, unless the first time was taken back.
create unique index one_import_of_a_file on listing_import (account_id, file_hash) where state in ('running', 'done');

create table listing_import_row (
  import_id uuid not null references listing_import(id) on delete cascade,
  line      int not null check (line > 0),
  facts     jsonb not null,
  problems  jsonb not null default '[]',
  pictures  text[] not null default '{}',
  state     text not null default 'waiting' check (state in ('wrong', 'waiting', 'made', 'match', 'refused', 'undone')),
  offer_id  uuid references offer(id),
  primary key (import_id, line)
);
create index listing_import_row_offer on listing_import_row (offer_id) where offer_id is not null;

-- Leads ----------------------------------------------------------------------

-- Where the seller's side stands with a buyer. The buyer never sees any of it.
create table lead (
  conversation_id uuid primary key references conversation(id) on delete cascade,
  state           text not null default 'new' check (state in ('new', 'answered', 'visit', 'price', 'closed')),
  -- True once a person chose the state, so that events no longer move it.
  by_hand         boolean not null default false,
  closed_reason   text check (closed_reason in ('sold', 'let', 'not_interested', 'no_answer', 'other')),
  changed_by      uuid references account(id),
  changed_at      timestamptz not null default now(),
  check (closed_reason is null or state = 'closed')
);

create table lead_note (
  id              uuid primary key default uuidv7(),
  conversation_id uuid not null references conversation(id) on delete cascade,
  author_id       uuid not null references account(id),
  body            text not null check (length(trim(body)) between 1 and 2000),
  remind_at       timestamptz,
  done_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index lead_note_of on lead_note (conversation_id, created_at);
create index lead_note_due on lead_note (remind_at) where done_at is null and remind_at is not null;

alter table offer_day add column saves int not null default 0;
alter table offer_day add column visits int not null default 0;

-- How long buyers wait for a first answer. Worked out by the worker, shown only when it is good.
create table seller_answer (
  account_id     uuid primary key references account(id),
  first_messages int not null check (first_messages >= 0),
  answered       int not null check (answered between 0 and first_messages),
  middle_minutes int check (middle_minutes >= 0),
  counted_at     timestamptz not null default now()
);

-- Reasons to come back ---------------------------------------------------------

-- What a person last knew of a saved property, so that a price that goes up and down is no news.
alter table saved_property add column known_low_paise bigint;
alter table saved_property add column known_state text;

-- Reviews of a locality --------------------------------------------------------

create table locality_review (
  id            uuid primary key default uuidv7(),
  locality_id   uuid not null references locality(id),
  author_id     uuid not null references account(id),
  water         int check (water between 1 and 5),
  power         int check (power between 1 and 5),
  noise         int check (noise between 1 and 5),
  roads         int check (roads between 1 and 5),
  safety        int check (safety between 1 and 5),
  transport     int check (transport between 1 and 5),
  body          text not null check (length(trim(body)) between 10 and 2000),
  lives         text not null check (lives in ('now', 'before')),
  from_year     int check (from_year between 1950 and 2100),
  to_year       int check (to_year >= from_year),
  -- How we know that the person lives or lived there.
  known_by      text not null check (known_by in ('own_word', 'listing', 'near_there', 'paper')),
  -- The browser it was written in, as a keyed hash, to find many accounts of one person.
  browser       bytea,
  state         text not null default 'shown' check (state in ('waiting', 'shown', 'hidden')),
  hidden_reason text,
  decided_by    uuid references account(id),
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (locality_id, author_id),
  check (num_nonnulls(water, power, noise, roads, safety, transport) > 0),
  check (state <> 'hidden' or hidden_reason is not null)
);
create index locality_review_shown on locality_review (locality_id, created_at desc) where state = 'shown';
create index locality_review_waiting on locality_review (created_at) where state = 'waiting';
create index locality_review_browser on locality_review (locality_id, browser) where browser is not null;

alter table complaint drop constraint complaint_subject_type_check;
alter table complaint add constraint complaint_subject_type_check
  check (subject_type in ('property', 'offer', 'account', 'message', 'media', 'review', 'locality_review', 'service'));

-- Checks that scale ------------------------------------------------------------

-- Who decided a check is in provider and checked_by. These say how sure the supplier was.
alter table verification add column level text check (level in ('clear', 'unclear', 'risky'));
alter table verification add column supplier_reference text;
-- One of twenty that passed without a person is looked at again.
alter table verification add column sampled boolean not null default false;
alter table verification add column second_by uuid references account(id);
alter table verification add constraint two_different_people check (second_by is distinct from checked_by or second_by is null);

-- What the public register of a state said on a day.
create table register_look (
  id         uuid primary key default uuidv7(),
  kind       text not null check (kind in ('agent', 'project')),
  state_code text not null,
  number     text not null,
  found      boolean not null,
  holder     text,
  valid_to   date,
  copy       jsonb not null default '{}',
  looked_at  timestamptz not null default now()
);
create index register_look_newest on register_look (kind, state_code, number, looked_at desc);

-- Videos and phone photos ------------------------------------------------------

-- What was sent, before it was turned into something every browser shows.
alter table media add column source_type text check (length(source_type) <= 60);
alter table media add column seconds numeric(8, 2) check (seconds >= 0);

-- Landmarks and travel time ----------------------------------------------------

alter table place drop constraint place_kind_check;
alter table place add constraint place_kind_check check (kind in
  ('metro', 'rail', 'bus', 'airport', 'school', 'college', 'hospital', 'market', 'park', 'office'));
alter table place add column source_reference text;
alter table place add column licence text;
alter table place add column seen_on date;

-- Answers of the map supplier. `spot` is a rounded point, never the property, and a row goes when the
-- supplier's terms say so.
create table travel_time (
  spot       text not null check (spot ~ '^-?[0-9.]+,-?[0-9.]+$'),
  place_id   uuid not null references place(id) on delete cascade,
  way        text not null check (way in ('car', 'two_wheeler', 'bus')),
  minutes    int not null check (minutes >= 0),
  metres     int not null check (metres >= 0),
  supplier   text not null,
  asked_at   timestamptz not null default now(),
  ends_at    timestamptz not null,
  primary key (spot, place_id, way)
);
create index travel_time_end on travel_time (ends_at);

-- What a supplier found that a reviewer should know. It decides nothing.
alter table offer_check add column hint jsonb;

-- Linked accounts --------------------------------------------------------------

alter table fraud_signal add column score int check (score between 0 and 100);
-- A decision that turned out wrong is kept, to correct the rules.
alter table fraud_signal add column was_wrong boolean not null default false;

-- Who may do what --------------------------------------------------------------

do $$
declare
  t record;
  mine constant text := 'account_id = (select current_account())';
  my_offers constant text := 'offer_id in (select id from offer where seller_id = (select current_account()))';
  seen_offers constant text := 'offer_id in (select id from offer where status not in (''draft'', ''checking'') or seller_id = (select current_account()))';
  my_leads constant text := 'conversation_id in (select id from conversation where seller_id = (select current_account()))';
begin
  for t in select * from (values
    ('project_unit_type',    seen_offers, my_offers, true, true),
    ('project_progress',     seen_offers, my_offers, true, true),
    ('project_registration', seen_offers, my_offers, true, true),
    ('listing_import',       mine, mine, true, false),
    ('listing_import_row',   'import_id in (select id from listing_import)', 'import_id in (select id from listing_import where account_id = (select current_account()))', true, false),
    ('lead',                 my_leads, my_leads, false, false),
    ('lead_note',            my_leads, my_leads, false, false),
    ('locality_review',      'state = ''shown'' or author_id = (select current_account())', 'author_id = (select current_account())', true, true)
  ) as x(name, own_read, own_write, staff_read, staff_write)
  loop
    execute format('alter table %I enable row level security', t.name);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('create policy own_read on %I for select to marketplace_app using (%s)', t.name, t.own_read);
    execute format('create policy own_insert on %I for insert to marketplace_app with check (%s)', t.name, t.own_write);
    execute format('create policy own_update on %I for update to marketplace_app using (%s) with check (%s)', t.name, t.own_write, t.own_write);
    execute format('create policy own_delete on %I for delete to marketplace_app using (%s)', t.name, t.own_write);
    if t.staff_read then
      execute format('create policy staff_read on %I for select to marketplace_app using ((select is_staff()))', t.name);
    end if;
    if t.staff_write then
      execute format('create policy staff_update on %I for update to marketplace_app using ((select is_staff())) with check ((select is_staff()))', t.name);
    end if;
    execute format('comment on table %I is %L', t.name, 'private');
  end loop;

  -- Who works where. A member sees the office and the others in it. Changes go through the program (system).
  alter table organisation enable row level security;
  alter table organisation_member enable row level security;
  alter table organisation_invite enable row level security;
  for t in select unnest(array['organisation', 'organisation_member', 'organisation_invite']) as name
  loop
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('create policy staff_read on %I for select to marketplace_app using ((select is_staff()))', t.name);
    execute format('comment on table %I is %L', t.name, 'private');
  end loop;

  for t in select unnest(array['register_look', 'travel_time']) as name
  loop
    execute format('alter table %I enable row level security', t.name);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('create policy staff_all on %I to marketplace_app using ((select is_staff())) with check ((select is_staff()))', t.name);
    execute format('comment on table %I is %L', t.name, 'staff');
  end loop;
end $$;
comment on table seller_answer is 'public';

-- The office a person works in, or null. A function, because a rule on the members would ask itself.
create function my_office() returns uuid
language sql stable security definer set search_path = public as $$
  select m.organisation_id from organisation_member m join organisation o on o.id = m.organisation_id
  where m.account_id = current_account() and m.left_at is null and o.closed_at is null
$$;
revoke execute on function my_office() from public;
grant execute on function my_office() to marketplace_app, marketplace_worker;
create policy own_read on organisation for select to marketplace_app using (id = (select my_office()));
create policy own_read on organisation_member for select to marketplace_app
  using (organisation_id = (select my_office()) or account_id = (select current_account()));
create policy own_read on organisation_invite for select to marketplace_app using (organisation_id = (select my_office()));

grant select, insert, update, delete on
  project_unit_type, project_progress, project_registration, organisation, organisation_member, organisation_invite,
  listing_import, listing_import_row, lead, lead_note, locality_review, register_look, travel_time
to marketplace_app, marketplace_worker;
grant select on seller_answer to marketplace_app;
grant select, insert, update, delete on seller_answer to marketplace_worker;
