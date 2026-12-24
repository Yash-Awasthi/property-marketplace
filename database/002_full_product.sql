-- Tables for the remaining product features. Requires 001_core.sql.

-- Staff work ----------------------------------------------------------------

create table staff_approval (
  id           uuid primary key default uuidv7(),
  action       text not null,
  subject_type text not null,
  subject_id   uuid not null,
  requested_by uuid not null references account(id),
  reason       text not null,
  approved_by  uuid references account(id),
  decision     text check (decision in ('approved', 'refused')),
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  constraint two_different_people check (approved_by is distinct from requested_by),
  check ((decision is null) = (approved_by is null) and (decision is null) = (decided_at is null))
);

create table data_request (
  id           uuid primary key default uuidv7(),
  account_id   uuid not null references account(id),
  kind         text not null check (kind in ('download', 'correct', 'delete', 'nominate')),
  details      jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  due_at       timestamptz not null,
  completed_at timestamptz
);
create index data_request_open on data_request (due_at) where completed_at is null;

create table site_visit (
  id           uuid primary key default uuidv7(),
  offer_id     uuid not null references offer(id),
  staff_id     uuid references account(id),
  scheduled_at timestamptz,
  visited_at   timestamptz,
  latitude     double precision,
  longitude    double precision,
  findings     jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  check (visited_at is null or (staff_id is not null and latitude is not null and longitude is not null))
);

-- Property information ------------------------------------------------------

create table land_record (
  id          uuid primary key default uuidv7(),
  property_id uuid not null references property(id),
  source      text not null,
  is_certified boolean not null default false,
  record      jsonb not null,
  fetched_at  timestamptz not null default now()
);
create index land_record_latest on land_record (property_id, fetched_at desc);

create table place (
  id         uuid primary key default uuidv7(),
  kind       text not null check (kind in ('metro', 'rail', 'bus', 'school', 'college', 'hospital', 'office')),
  name_en    text not null,
  name_hi    text,
  latitude   double precision not null,
  longitude  double precision not null,
  source     text not null
);
create index place_position on place using gist (point(longitude, latitude));

create table comparison_item (
  account_id  uuid not null references account(id),
  slot        int not null check (slot between 1 and 4),
  property_id uuid not null references property(id),
  primary key (account_id, slot),
  unique (account_id, property_id)
);

create table locality_price (
  locality_id  uuid not null references locality(id),
  month        date not null check (extract(day from month) = 1),
  type         property_type not null,
  intent       offer_intent not null,
  record_count int not null check (record_count > 0),
  median_paise_per_sqft bigint not null check (median_paise_per_sqft > 0),
  primary key (locality_id, month, type, intent)
);

create table professional (
  id           uuid primary key default uuidv7(),
  kind         text not null check (kind in ('lawyer', 'surveyor')),
  name         text not null,
  licence      text not null,
  state_code   text not null,
  pays_us      boolean not null default false,
  checked_at   timestamptz,
  active       boolean not null default false,
  check (not active or checked_at is not null)
);

create table referral (
  id              uuid primary key default uuidv7(),
  account_id      uuid not null references account(id),
  professional_id uuid not null references professional(id),
  property_id     uuid references property(id),
  payment_disclosed boolean not null,
  status          text not null default 'requested' check (status in ('requested', 'accepted', 'declined', 'completed', 'cancelled')),
  created_at      timestamptz not null default now()
);

-- Calls, visits and reviews -------------------------------------------------

alter table call_record add column medium text not null default 'browser_voice'
  check (medium in ('browser_voice', 'browser_video', 'masked_phone'));
alter table call_record add column provider_reference text unique;

create table recording (
  id               uuid primary key default uuidv7(),
  call_id          uuid not null unique references call_record(id),
  buyer_agreed_at  timestamptz not null,
  seller_agreed_at timestamptz not null,
  storage_key      text unique,
  started_at       timestamptz not null default now(),
  stopped_at       timestamptz,
  delete_after     timestamptz not null,
  check (started_at >= greatest(buyer_agreed_at, seller_agreed_at))
);

create table visit_share (
  id         uuid primary key default uuidv7(),
  visit_id   uuid not null references visit(id),
  account_id uuid not null references account(id),
  token_hash bytea not null unique,
  expires_at timestamptz not null
);

create table review (
  id          uuid primary key default uuidv7(),
  visit_id    uuid not null references visit(id),
  author_id   uuid not null references account(id),
  subject_id  uuid not null references account(id),
  rating      int not null check (rating between 1 and 5),
  body        text not null check (length(body) between 10 and 2000),
  reply       text check (length(reply) <= 2000),
  hidden_reason text,
  created_at  timestamptz not null default now(),
  unique (visit_id, author_id),
  check (author_id <> subject_id)
);

create function review_needs_visit() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from visit v join conversation c on c.id = v.conversation_id
    where v.id = new.visit_id and v.status = 'completed'
      and ((new.author_id = c.buyer_id and new.subject_id = c.seller_id)
        or (new.author_id = c.seller_id and new.subject_id = c.buyer_id))
  ) then
    raise exception 'a review needs a completed visit between these people' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger review_visit before insert on review for each row execute function review_needs_visit();

create table notification (
  id         uuid primary key default uuidv7(),
  account_id uuid not null references account(id),
  dedupe_key text not null,
  channel    text not null check (channel in ('site', 'browser', 'email', 'sms')),
  template   text not null,
  data       jsonb not null default '{}',
  sent_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (account_id, channel, dedupe_key)
);

-- Plans, payments and refunds. Built, but switched off while the site is free.

create table product_setting (
  name       text primary key,
  enabled    boolean not null default false,
  changed_by uuid references account(id),
  changed_at timestamptz not null default now()
);
insert into product_setting (name) values ('platform_fee'), ('advertising');

create table plan (
  id            uuid primary key default uuidv7(),
  name          text not null,
  price_paise   bigint not null check (price_paise > 0),
  tax_percent   numeric(5, 2) not null check (tax_percent >= 0),
  days          int not null check (days > 0),
  promises      jsonb not null,
  refund_terms  text not null,
  active_from   timestamptz not null,
  active_to     timestamptz
);

create table subscription (
  id           uuid primary key default uuidv7(),
  account_id   uuid not null references account(id),
  plan_id      uuid not null references plan(id),
  terms_copy   jsonb not null,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  cancelled_at timestamptz,
  check (ends_at > starts_at)
);

create table campaign (
  id           uuid primary key default uuidv7(),
  account_id   uuid not null references account(id),
  offer_id     uuid references offer(id),
  is_project   boolean not null,
  rera_verification_id uuid references verification(id),
  area         jsonb not null,
  budget_paise bigint not null check (budget_paise > 0),
  spent_paise  bigint not null default 0,
  status       text not null default 'draft' check (status in ('draft', 'checking', 'running', 'paused', 'ended', 'refused')),
  starts_at    timestamptz,
  ends_at      timestamptz,
  constraint never_overspend check (spent_paise between 0 and budget_paise),
  constraint project_advert_needs_rera check (status <> 'running' or not is_project or rera_verification_id is not null)
);

create table payment (
  id                 uuid primary key default uuidv7(),
  account_id         uuid not null references account(id),
  subscription_id    uuid references subscription(id),
  campaign_id        uuid references campaign(id),
  amount_paise       bigint not null check (amount_paise > 0),
  status             text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  provider_reference text unique,
  invoice_number     text unique,
  created_at         timestamptz not null default now(),
  paid_at            timestamptz,
  check (num_nonnulls(subscription_id, campaign_id) = 1),
  check (status <> 'paid' or (paid_at is not null and provider_reference is not null and invoice_number is not null))
);

create table refund (
  id                 uuid primary key default uuidv7(),
  payment_id         uuid not null references payment(id),
  amount_paise       bigint not null check (amount_paise > 0),
  reason             text not null,
  automatic          boolean not null,
  status             text not null default 'approved' check (status in ('approved', 'sent', 'completed', 'failed')),
  provider_reference text unique,
  due_at             timestamptz not null,
  created_at         timestamptz not null default now()
);
create index refund_payment on refund (payment_id);

-- Locks the payment first, so two refunds at once cannot exceed what was paid.
create function refund_within_payment() returns trigger language plpgsql as $$
declare
  paid bigint;
  already bigint;
begin
  select amount_paise into paid from payment where id = new.payment_id and status = 'paid' for update;
  if paid is null then
    raise exception 'only a completed payment can be refunded' using errcode = 'check_violation';
  end if;
  select coalesce(sum(amount_paise), 0) into already
    from refund where payment_id = new.payment_id and status <> 'failed' and id <> new.id;
  if new.status <> 'failed' and already + new.amount_paise > paid then
    raise exception 'refunds cannot exceed the payment' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger refund_limit before insert or update on refund for each row execute function refund_within_payment();

-- Every notice from the payment company is stored once, even if it is sent again.
create table payment_notice (
  provider_event_id text primary key,
  payload           jsonb not null,
  received_at       timestamptz not null default now(),
  processed_at      timestamptz
);

-- Public figures ------------------------------------------------------------

create table trust_report (
  month        date primary key check (extract(day from month) = 1),
  figures      jsonb not null,
  method       text not null,
  published_at timestamptz
);
