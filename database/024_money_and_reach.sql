-- Tables and columns for stage 7. Only additions. Everything that uses them is switched off until a supplier is chosen.
-- Rent papers and shared living get their tables with the texts of the lawyer, so they are not here.

-- Payments ---------------------------------------------------------------------

-- Numbers of invoices follow each other without a gap, so they are counted in a row and not by a sequence.
create table invoice_series (
  name text primary key,
  last int not null default 0 check (last >= 0)
);

-- What the tax office sees. It is never changed: a refund gets a credit note of its own.
create table tax_invoice (
  id              uuid primary key default uuidv7(),
  kind            text not null check (kind in ('invoice', 'credit_note')),
  payment_id      uuid not null references payment(id),
  refund_id       uuid unique references refund(id),
  series          text not null references invoice_series(name),
  serial          int not null check (serial > 0),
  number          text not null unique,
  issued_at       timestamptz not null default now(),
  buyer_name      text not null,
  buyer_tax_number text,
  -- The state decides between one tax and two halves.
  place_of_supply text not null,
  tax_percent     numeric(5, 2) not null check (tax_percent >= 0),
  net_paise       bigint not null check (net_paise >= 0),
  central_paise   bigint not null default 0 check (central_paise >= 0),
  state_paise     bigint not null default 0 check (state_paise >= 0),
  joint_paise     bigint not null default 0 check (joint_paise >= 0),
  total_paise     bigint not null check (total_paise > 0),
  unique (series, serial),
  check (total_paise = net_paise + central_paise + state_paise + joint_paise),
  check ((kind = 'credit_note') = (refund_id is not null)),
  check (joint_paise = 0 or (central_paise = 0 and state_paise = 0))
);
create unique index one_invoice_for_a_payment on tax_invoice (payment_id) where kind = 'invoice';

create function tax_invoice_is_fixed() returns trigger language plpgsql as $$
begin
  raise exception 'an invoice is never changed' using errcode = 'check_violation';
end $$;
create trigger tax_invoice_fixed before update on tax_invoice for each row execute function tax_invoice_is_fixed();

alter table payment add column supplier text;
-- The payment page of the company, and what it calls this payment before it is paid.
alter table payment add column order_reference text unique;
alter table payment add column failed_reason text;
-- A refund that the company refused is tried again or decided by a person.
alter table refund add column tries int not null default 0 check (tries >= 0);
alter table refund add column last_error text;

-- Each day the list of the company is laid beside ours. A row is a difference that a person has to explain.
create table payment_difference (
  id           uuid primary key default uuidv7(),
  day          date not null,
  reference    text not null,
  kind         text not null check (kind in ('missing_here', 'missing_there', 'other_amount', 'other_state')),
  ours_paise   bigint,
  theirs_paise bigint,
  found_at     timestamptz not null default now(),
  explained_by uuid references account(id),
  explained_at timestamptz,
  explanation  text,
  unique (day, reference, kind),
  check ((explained_at is null) = (explanation is null))
);

-- Adverts ------------------------------------------------------------------------

-- The most an advertiser pays in one day, and for one person who saw it.
alter table campaign add column daily_paise bigint check (daily_paise > 0);
alter table campaign add column view_paise bigint check (view_paise > 0);
alter table campaign add column paused_reason text;

-- One visitor counts once a day. The visitor is a keyed hash that changes every day, as in offer_view.
create table campaign_view (
  campaign_id uuid not null references campaign(id),
  day         date not null default current_date,
  visitor     bytea not null,
  primary key (campaign_id, day, visitor)
);

create table campaign_day (
  campaign_id uuid not null references campaign(id),
  day         date not null default current_date,
  views       int not null default 0 check (views >= 0),
  contacts    int not null default 0 check (contacts >= 0),
  spent_paise bigint not null default 0 check (spent_paise >= 0),
  primary key (campaign_id, day)
);

-- Calls to ordinary phones -------------------------------------------------------

alter table call_record drop constraint call_record_medium_check;
alter table call_record add constraint call_record_medium_check
  check (medium in ('browser_voice', 'browser_video', 'masked_phone', 'phone'));

-- The numbers themselves are with the supplier. Here is only which call it was and when the lent number ended.
create table phone_call (
  call_id          uuid primary key references call_record(id) on delete cascade,
  supplier         text not null,
  supplier_id      text unique,
  state            text not null default 'asked' check (state in ('asked', 'ringing', 'talking', 'ended', 'failed')),
  number_ends_at   timestamptz not null,
  number_returned_at timestamptz,
  seconds          int check (seconds >= 0),
  created_at       timestamptz not null default now()
);
create index phone_call_open on phone_call (number_ends_at) where number_returned_at is null;

-- Land records from a source -----------------------------------------------------

alter table land_record add column recorded_on date;
alter table land_record add column asked_with text check (asked_with in ('khasra', 'ulpin'));
alter table land_record add column supplier text;
-- What differs from the listing, by field. Empty when all is the same, null when nobody compared it.
alter table land_record add column differences jsonb;
alter table land_record add column looked_by uuid references account(id);
alter table land_record add column looked_at timestamptz;

-- Registered prices --------------------------------------------------------------

-- Only sums of many sales are kept, never one sale. A correction of the source replaces the row and says when.
create table registered_price (
  locality_id  uuid not null references locality(id),
  type         property_type not null,
  period_from  date not null,
  period_to    date not null,
  source       text not null,
  sales        int not null check (sales > 0),
  median_paise_per_sqft bigint not null check (median_paise_per_sqft > 0),
  source_date  date not null,
  received_at  timestamptz not null default now(),
  corrected_at timestamptz,
  primary key (locality_id, type, period_from, period_to, source),
  check (period_to >= period_from)
);

-- Three-dimensional scans --------------------------------------------------------

alter type media_kind add value if not exists 'scan_3d';

-- Partners -----------------------------------------------------------------------

create table partner_key (
  id              uuid primary key default uuidv7(),
  organisation_id uuid not null references organisation(id),
  name            text not null check (length(trim(name)) between 1 and 60),
  -- The first letters are shown, so that a person knows which key it is. The rest is only a hash.
  shown           text not null,
  key_hash        bytea not null unique,
  rights          text[] not null check (cardinality(rights) > 0 and rights <@ array['listings.write', 'listings.read', 'leads.read']),
  created_by      uuid not null references account(id),
  created_at      timestamptz not null default now(),
  ends_at         timestamptz not null,
  ended_at        timestamptz,
  ended_by        uuid references account(id),
  last_used_at    timestamptz,
  check (ends_at > created_at)
);
create index partner_key_office on partner_key (organisation_id);

create table partner_address (
  id              uuid primary key default uuidv7(),
  organisation_id uuid not null references organisation(id),
  url             text not null check (url ~ '^https://' and length(url) <= 500),
  secret_encrypted bytea not null,
  events          text[] not null check (cardinality(events) > 0),
  created_by      uuid not null references account(id),
  created_at      timestamptz not null default now(),
  ended_at        timestamptz
);
create index partner_address_office on partner_address (organisation_id) where ended_at is null;

create table partner_event (
  id           uuid primary key default uuidv7(),
  address_id   uuid not null references partner_address(id),
  kind         text not null,
  data         jsonb not null,
  created_at   timestamptz not null default now(),
  tries        int not null default 0 check (tries >= 0),
  next_try_at  timestamptz default now(),
  delivered_at timestamptz,
  given_up_at  timestamptz,
  last_answer  text check (length(last_answer) <= 200),
  check (num_nonnulls(delivered_at, given_up_at) <= 1)
);
create index partner_event_due on partner_event (next_try_at) where delivered_at is null and given_up_at is null;

-- The listing under the name that the partner's own system uses.
alter table offer add column partner_reference text check (length(partner_reference) between 1 and 100);
create unique index offer_partner_reference on offer (organisation_id, partner_reference) where partner_reference is not null;

-- Sign-in through the office's own account system.
create table organisation_sign_in (
  organisation_id uuid primary key references organisation(id),
  issuer          text not null check (issuer ~ '^https://'),
  client_id       text not null,
  secret_encrypted bytea not null,
  -- Only addresses of this domain are let in by it.
  domain          text not null unique check (domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  proved_at       timestamptz,
  created_by      uuid not null references account(id),
  created_at      timestamptz not null default now()
);

-- Numbers for decisions ----------------------------------------------------------

-- Counts only. No names, contacts, texts or exact places, and nothing about fewer than ten people.
create table report_figure (
  month      date not null check (extract(day from month) = 1),
  figure     text not null,
  city       text not null default '',
  type       text not null default '',
  value      numeric not null,
  people     int not null check (people >= 10),
  counted_at timestamptz not null default now(),
  primary key (month, figure, city, type)
);

-- Who may do what ----------------------------------------------------------------

do $$
declare
  t record;
  mine constant text := 'account_id = (select current_account())';
  my_office constant text := 'organisation_id = (select my_office())';
begin
  for t in select * from (values
    ('tax_invoice',          'payment_id in (select id from payment where account_id = (select current_account()))', true),
    ('campaign_day',         'campaign_id in (select id from campaign where account_id = (select current_account()))', true),
    ('phone_call',           'call_id in (select id from call_record)', false),
    ('partner_key',          my_office, true),
    ('partner_address',      my_office, true),
    ('partner_event',        'address_id in (select id from partner_address where organisation_id = (select my_office()))', false),
    ('organisation_sign_in', my_office, true)
  ) as x(name, own_read, staff_read)
  loop
    execute format('alter table %I enable row level security', t.name);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('create policy own_read on %I for select to marketplace_app using (%s)', t.name, t.own_read);
    if t.staff_read then
      execute format('create policy staff_read on %I for select to marketplace_app using ((select is_staff()))', t.name);
    end if;
    execute format('comment on table %I is %L', t.name, 'private');
  end loop;

  for t in select unnest(array['payment_difference', 'invoice_series', 'campaign_view', 'report_figure']) as name
  loop
    execute format('alter table %I enable row level security', t.name);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('create policy staff_all on %I to marketplace_app using ((select is_staff())) with check ((select is_staff()))', t.name);
    execute format('comment on table %I is %L', t.name, 'staff');
  end loop;
end $$;
comment on table registered_price is 'public';

grant select, insert, update, delete on
  payment_difference, campaign_view, campaign_day, phone_call, partner_key, partner_address, partner_event, organisation_sign_in, report_figure
to marketplace_app, marketplace_worker;
grant select, insert, update on invoice_series to marketplace_app, marketplace_worker;
-- An invoice is written once.
grant select, insert on tax_invoice to marketplace_app, marketplace_worker;
grant select on registered_price to marketplace_app;
grant select, insert, update, delete on registered_price to marketplace_worker;
