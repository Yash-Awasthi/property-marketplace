-- Core schema. Plain PostgreSQL 18, plus pg_trgm for spelling-tolerant search.
-- Money is stored in paise as whole numbers. Times are stored with time zone.
-- Background job tables belong to the job library and are not defined here.

create extension if not exists pg_trgm;

create type account_status  as enum ('active', 'restricted', 'suspended', 'deleted');
create type role_name       as enum ('member', 'broker', 'builder', 'reviewer', 'support', 'admin');
create type check_result    as enum ('pending', 'passed', 'failed', 'expired');
create type property_type   as enum ('home', 'flat', 'building', 'commercial_unit', 'plot', 'farmland', 'project');
create type property_status as enum ('open', 'frozen', 'merged');
create type offer_intent    as enum ('sale', 'rent');
create type offer_status    as enum ('draft', 'checking', 'live', 'paused', 'closed', 'expired', 'removed');
create type seller_role     as enum ('owner', 'representative', 'broker', 'builder');
create type media_kind      as enum ('photo', 'video', 'photo_360', 'video_360', 'model_3d', 'floor_plan', 'hosted_tour');
create type media_state     as enum ('uploading', 'checking', 'ready', 'rejected');

-- Refuses changes to history tables. Scheduled retention sets app.retention to 'on'.
create function refuse_change() returns trigger language plpgsql as $$
begin
  if current_setting('app.retention', true) = 'on' then
    return coalesce(new, old);
  end if;
  raise exception '% is append-only', tg_table_name using errcode = 'restrict_violation';
end $$;

-- Accounts ------------------------------------------------------------------

create table account (
  id               uuid primary key default uuidv7(),
  phone_hash       bytea unique,
  phone_encrypted  bytea,
  email_hash       bytea unique,
  email_encrypted  bytea,
  display_name     text not null check (length(trim(display_name)) between 1 and 80),
  language         text not null default 'hi' check (language in ('hi', 'en')),
  status           account_status not null default 'active',
  adult_confirmed_at timestamptz,
  created_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  check (status = 'deleted' or phone_hash is not null or email_hash is not null)
);

create table account_role (
  account_id uuid not null references account(id),
  role       role_name not null,
  granted_by uuid references account(id),
  granted_at timestamptz not null default now(),
  primary key (account_id, role)
);

create table session (
  id          uuid primary key default uuidv7(),
  account_id  uuid not null references account(id),
  token_hash  bytea not null unique,
  device      text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  revoked_at  timestamptz
);
create index session_account on session (account_id) where revoked_at is null;

create table consent (
  id             uuid primary key default uuidv7(),
  account_id     uuid not null references account(id),
  purpose        text not null,
  notice_version text not null,
  language       text not null,
  given          boolean not null,
  recorded_at    timestamptz not null default now()
);
create index consent_latest on consent (account_id, purpose, recorded_at desc);

create table verification (
  id          uuid primary key default uuidv7(),
  account_id  uuid not null references account(id),
  kind        text not null check (kind in ('identity', 'rera_agent', 'rera_project', 'business', 'live_video')),
  provider    text not null,
  reference   text,
  result      check_result not null default 'pending',
  checked_at  timestamptz,
  expires_at  timestamptz,
  created_at  timestamptz not null default now(),
  check (result = 'pending' or checked_at is not null)
);
create index verification_account on verification (account_id, kind, created_at desc);

-- Places and state rules ----------------------------------------------------

create table state_rule_set (
  id             uuid primary key default uuidv7(),
  state_code     text not null,
  version        int not null,
  open_to_public boolean not null default false,
  rules          jsonb not null,
  sources        jsonb not null,
  reviewed_by    text,
  effective_from date not null,
  unique (state_code, version),
  check (not open_to_public or reviewed_by is not null)
);

create table locality (
  id            uuid primary key default uuidv7(),
  official_code text not null unique,
  state_code    text not null,
  district      text not null,
  tehsil        text,
  name_en       text not null,
  name_hi       text,
  aliases       text[] not null default '{}'
);
create index locality_name_en on locality using gin (name_en gin_trgm_ops);
create index locality_name_hi on locality using gin (name_hi gin_trgm_ops);

-- Properties: one row per real place ----------------------------------------

create table property (
  id            uuid primary key default uuidv7(),
  type          property_type not null,
  status        property_status not null default 'open',
  merged_into   uuid references property(id),
  state_code    text not null,
  locality_id   uuid not null references locality(id),
  typed_address text not null check (length(trim(typed_address)) >= 10),
  pin_code      text not null check (pin_code ~ '^[1-9][0-9]{5}$'),
  latitude      double precision not null check (latitude between 6 and 38),
  longitude     double precision not null check (longitude between 68 and 98),
  location_from text not null check (location_from in ('map', 'device', 'site_visit')),
  area_sqft     numeric(14, 2) not null check (area_sqft > 0),
  bedrooms      int check (bedrooms between 0 and 50),
  details       jsonb not null default '{}',
  boundary      polygon,
  boundary_geojson jsonb,
  version       int not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((status = 'merged') = (merged_into is not null)),
  check (merged_into is distinct from id)
);
create index property_place    on property using gist (point(longitude, latitude));
create index property_boundary on property using gist (boundary) where boundary is not null;
create index property_locality on property (locality_id, type);

create table property_identity (
  key         text primary key,
  kind        text not null check (kind in ('khasra', 'ulpin', 'unit', 'municipal', 'rera_project')),
  property_id uuid not null references property(id)
);
create index property_identity_property on property_identity (property_id);

create table match_decision (
  id            uuid primary key default uuidv7(),
  property_id   uuid not null references property(id),
  candidate_id  uuid not null references property(id),
  score         numeric(4, 3) not null check (score between 0 and 1),
  signals       jsonb not null,
  outcome       text not null check (outcome in ('same', 'different', 'waiting')),
  decided_by    uuid references account(id),
  reason        text,
  decided_at    timestamptz,
  created_at    timestamptz not null default now()
);
create index match_waiting on match_decision (created_at) where outcome = 'waiting';

-- Offers: one row per seller of a property ----------------------------------

create table offer (
  id                 uuid primary key default uuidv7(),
  property_id        uuid not null references property(id),
  seller_id          uuid not null references account(id),
  seller_role        seller_role not null,
  intent             offer_intent not null,
  status             offer_status not null default 'draft',
  price_paise        bigint check (price_paise > 0),
  deposit_paise      bigint check (deposit_paise >= 0),
  maintenance_paise  bigint check (maintenance_paise >= 0),
  brokerage_paise    bigint check (brokerage_paise >= 0),
  available_from     date,
  notice_period_days int check (notice_period_days between 0 and 365),
  description        text not null default '' check (length(description) <= 5000),
  rule_set_id        uuid references state_rule_set(id),
  authority_checked_at timestamptz,
  availability_confirmed_at timestamptz,
  published_at       timestamptz,
  closed_reason      text,
  version            int not null default 1,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint live_offer_is_complete check (
    status <> 'live' or (
      price_paise is not null and authority_checked_at is not null and rule_set_id is not null
      and published_at is not null and availability_confirmed_at is not null
      and (intent = 'sale' or (deposit_paise is not null and maintenance_paise is not null
        and available_from is not null and notice_period_days is not null))
    )
  )
);
create unique index one_open_offer_per_seller on offer (property_id, seller_id, intent)
  where status in ('draft', 'checking', 'live', 'paused');
create index offer_live     on offer (property_id, intent, price_paise) where status = 'live';
create index offer_seller   on offer (seller_id, status);
create index offer_reconfirm on offer (availability_confirmed_at) where status = 'live';

create table document (
  id            uuid primary key default uuidv7(),
  account_id    uuid not null references account(id),
  kind          text not null,
  storage_key   text not null unique,
  state         media_state not null default 'uploading',
  delete_after  timestamptz,
  held_for_case uuid,
  created_at    timestamptz not null default now()
);

create table authority (
  id          uuid primary key default uuidv7(),
  offer_id    uuid not null references offer(id),
  kind        text not null check (kind in ('title', 'owner_consent', 'power_of_attorney', 'rera_project')),
  document_id uuid references document(id),
  granted_by  uuid references account(id),
  result      check_result not null default 'pending',
  checked_by  uuid references account(id),
  checked_at  timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index authority_offer on authority (offer_id);

create table price_history (
  id          bigint generated always as identity primary key,
  offer_id    uuid not null references offer(id),
  price_paise bigint not null,
  recorded_at timestamptz not null default now()
);
create index price_history_offer on price_history (offer_id, recorded_at);

create table offer_event (
  id          bigint generated always as identity primary key,
  offer_id    uuid not null references offer(id),
  from_status offer_status,
  to_status   offer_status not null,
  recorded_at timestamptz not null default now()
);
create index offer_event_offer on offer_event (offer_id, recorded_at);

-- The database records price and status history, so no code path can forget to.
create function record_offer_history() returns trigger language plpgsql as $$
begin
  if new.price_paise is not null
     and (tg_op = 'INSERT' or new.price_paise is distinct from old.price_paise) then
    insert into price_history (offer_id, price_paise) values (new.id, new.price_paise);
  end if;
  if tg_op = 'INSERT' then
    insert into offer_event (offer_id, to_status) values (new.id, new.status);
  elsif new.status is distinct from old.status then
    insert into offer_event (offer_id, from_status, to_status) values (new.id, old.status, new.status);
  end if;
  return null;
end $$;
create trigger offer_history after insert or update on offer
  for each row execute function record_offer_history();

create table media (
  id              uuid primary key default uuidv7(),
  offer_id        uuid not null references offer(id),
  kind            media_kind not null,
  state           media_state not null default 'uploading',
  original_key    text unique,
  public_key      text,
  hosted_url      text,
  bytes           bigint check (bytes >= 0),
  sha256          bytea,
  picture_hash    bigint,
  altered         boolean not null default false,
  position        int not null default 0,
  rejected_reason text,
  created_at      timestamptz not null default now(),
  check ((kind = 'hosted_tour') = (hosted_url is not null))
);
create index media_offer   on media (offer_id, position);
create index media_sha     on media (sha256) where sha256 is not null;

create table saved_property (
  account_id  uuid not null references account(id),
  property_id uuid not null references property(id),
  saved_at    timestamptz not null default now(),
  primary key (account_id, property_id)
);

create table saved_search (
  id         uuid primary key default uuidv7(),
  account_id uuid not null references account(id),
  name       text not null,
  filters    jsonb not null,
  frequency  text not null default 'daily' check (frequency in ('instant', 'daily', 'weekly', 'off')),
  last_sent_at timestamptz,
  created_at timestamptz not null default now()
);

-- Conversations, calls and visits -------------------------------------------

create table conversation (
  id            uuid primary key default uuidv7(),
  offer_id      uuid not null references offer(id),
  buyer_id      uuid not null references account(id),
  seller_id     uuid not null references account(id),
  last_sequence bigint not null default 0,
  buyer_allows_calls  boolean not null default false,
  seller_allows_calls boolean not null default false,
  buyer_read_to  bigint not null default 0,
  seller_read_to bigint not null default 0,
  closed_at     timestamptz,
  created_at    timestamptz not null default now(),
  unique (offer_id, buyer_id),
  check (buyer_id <> seller_id)
);
create index conversation_buyer  on conversation (buyer_id, created_at desc);
create index conversation_seller on conversation (seller_id, created_at desc);

-- The browser creates the message id, so a repeated send cannot appear twice.
create table message (
  conversation_id uuid not null references conversation(id),
  sequence        bigint not null,
  id              uuid not null unique,
  sender_id       uuid not null references account(id),
  kind            text not null check (kind in ('text', 'media', 'document', 'visit', 'system')),
  body            text not null check (length(body) <= 4000),
  warning         text,
  sent_at         timestamptz not null default now(),
  primary key (conversation_id, sequence)
);

create table account_block (
  blocker_id uuid not null references account(id),
  blocked_id uuid not null references account(id),
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table visit (
  id              uuid primary key default uuidv7(),
  conversation_id uuid not null references conversation(id),
  starts_at       timestamptz not null,
  status          text not null default 'proposed'
                  check (status in ('proposed', 'confirmed', 'cancelled', 'completed', 'no_show')),
  proposed_by     uuid not null references account(id),
  created_at      timestamptz not null default now()
);
create index visit_upcoming on visit (starts_at) where status = 'confirmed';

create table call_record (
  id              uuid primary key default uuidv7(),
  conversation_id uuid not null references conversation(id),
  started_by      uuid not null references account(id),
  outcome         text not null check (outcome in ('ringing', 'answered', 'missed', 'declined', 'failed')),
  started_at      timestamptz not null default now(),
  ended_at        timestamptz
);

-- Trust, complaints and audit -----------------------------------------------

create table complaint (
  id              uuid primary key default uuidv7(),
  number          bigint generated always as identity unique,
  raised_by       uuid references account(id),
  category        text not null,
  subject_type    text not null check (subject_type in ('property', 'offer', 'account', 'message', 'media', 'service')),
  subject_id      uuid,
  description     text not null,
  assigned_to     uuid references account(id),
  created_at      timestamptz not null default now(),
  acknowledge_by  timestamptz not null,
  resolve_by      timestamptz not null,
  acknowledged_at timestamptz,
  resolved_at     timestamptz,
  outcome         text,
  check (resolved_at is null or outcome is not null)
);
create index complaint_open on complaint (resolve_by) where resolved_at is null;

create table audit_event (
  id           bigint generated always as identity primary key,
  actor_id     uuid,
  action       text not null,
  subject_type text not null,
  subject_id   uuid,
  reason       text,
  details      jsonb not null default '{}',
  recorded_at  timestamptz not null default now()
);
create index audit_subject on audit_event (subject_type, subject_id, recorded_at desc);

create trigger consent_append_only       before update or delete on consent       for each row execute function refuse_change();
create trigger price_history_append_only before update or delete on price_history for each row execute function refuse_change();
create trigger offer_event_append_only   before update or delete on offer_event   for each row execute function refuse_change();
create trigger audit_event_append_only   before update or delete on audit_event   for each row execute function refuse_change();

-- Request safety ------------------------------------------------------------

create table request_key (
  account_id   uuid not null references account(id),
  key          uuid not null,
  request_hash bytea not null,
  response     jsonb,
  created_at   timestamptz not null default now(),
  primary key (account_id, key)
);
create index request_key_age on request_key (created_at);

-- Unlogged: fast, and safe to lose on a crash.
create unlogged table rate_limit (
  bucket    text primary key,
  hits      int not null,
  resets_at timestamptz not null
);
