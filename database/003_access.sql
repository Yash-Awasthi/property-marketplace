-- Sign-in, change records and database access rules. Requires 001 and 002.

-- Sign-in -------------------------------------------------------------------

create table sign_in_code (
  id            uuid primary key default uuidv7(),
  contact_hash  bytea not null,
  code_hash     bytea not null,
  attempts      int not null default 0,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  used_at       timestamptz,
  constraint five_attempts_at_most check (attempts between 0 and 5),
  check (expires_at > created_at and expires_at <= created_at + interval '5 minutes')
);
create index sign_in_code_contact on sign_in_code (contact_hash, created_at desc);

create table passkey (
  credential_id bytea primary key,
  account_id    uuid not null references account(id),
  public_key    bytea not null,
  sign_count    bigint not null default 0,
  name          text not null,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index passkey_account on passkey (account_id);

create table notification_choice (
  account_id uuid not null references account(id),
  topic      text not null,
  channel    text not null check (channel in ('site', 'browser', 'email', 'sms')),
  enabled    boolean not null,
  primary key (account_id, topic, channel),
  constraint security_notices_stay_on check (topic <> 'security' or channel <> 'site' or enabled)
);

-- Changes to properties -----------------------------------------------------

create table property_change (
  id          bigint generated always as identity primary key,
  property_id uuid not null references property(id),
  changed_by  uuid references account(id),
  before      jsonb not null,
  after       jsonb not null,
  recorded_at timestamptz not null default now()
);
create index property_change_property on property_change (property_id, recorded_at);
create trigger property_change_append_only before update or delete on property_change
  for each row execute function refuse_change();

create function record_property_change() returns trigger language plpgsql as $$
begin
  if (new.latitude, new.longitude, new.typed_address, new.area_sqft, new.status, new.merged_into)
     is distinct from (old.latitude, old.longitude, old.typed_address, old.area_sqft, old.status, old.merged_into) then
    insert into property_change (property_id, changed_by, before, after) values (
      new.id,
      nullif(current_setting('app.account_id', true), '')::uuid,
      jsonb_build_object('latitude', old.latitude, 'longitude', old.longitude, 'address', old.typed_address, 'area', old.area_sqft, 'status', old.status, 'merged_into', old.merged_into),
      jsonb_build_object('latitude', new.latitude, 'longitude', new.longitude, 'address', new.typed_address, 'area', new.area_sqft, 'status', new.status, 'merged_into', new.merged_into)
    );
  end if;
  return null;
end $$;
create trigger property_history after update on property for each row execute function record_property_change();

-- Lists what moved, so that a merge can be undone.
create table property_merge (
  id            uuid primary key default uuidv7(),
  from_property uuid not null references property(id),
  into_property uuid not null references property(id),
  approval_id   uuid not null references staff_approval(id),
  moved         jsonb not null,
  created_at    timestamptz not null default now(),
  undone_at     timestamptz,
  check (from_property <> into_property)
);

create table live_video_check (
  id           uuid primary key default uuidv7(),
  offer_id     uuid not null references offer(id),
  reviewer_id  uuid references account(id),
  scheduled_at timestamptz,
  completed_at timestamptz,
  result       check_result not null default 'pending',
  checklist    jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  check (result = 'pending' or (reviewer_id is not null and completed_at is not null))
);

create table complaint_reply (
  id           uuid primary key default uuidv7(),
  complaint_id uuid not null references complaint(id),
  author_id    uuid references account(id),
  body         text not null check (length(body) between 1 and 5000),
  created_at   timestamptz not null default now()
);

create table complaint_appeal (
  complaint_id uuid primary key references complaint(id),
  raised_by    uuid not null references account(id),
  reason       text not null,
  first_reviewer uuid not null references account(id),
  reviewer_id  uuid references account(id),
  outcome      text,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  constraint appeal_needs_new_reviewer check (reviewer_id is distinct from first_reviewer)
);

-- Temporary permission for staff to open one private item for one case.
create table staff_access (
  id           uuid primary key default uuidv7(),
  staff_id     uuid not null references account(id),
  subject_type text not null check (subject_type in ('document', 'conversation')),
  subject_id   uuid not null,
  complaint_id uuid references complaint(id),
  reason       text not null check (length(trim(reason)) >= 10),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  check (expires_at > created_at and expires_at <= created_at + interval '8 hours')
);
create index staff_access_lookup on staff_access (staff_id, subject_type, subject_id, expires_at);

-- Database roles ------------------------------------------------------------
-- The API connects as marketplace_app and sets app.account_id for each transaction.
-- Workers connect as marketplace_worker. The website has no database role.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'marketplace_app') then create role marketplace_app nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'marketplace_worker') then create role marketplace_worker nologin; end if;
end $$;

grant usage on schema public to marketplace_app, marketplace_worker;
grant select, insert, update on all tables in schema public to marketplace_app, marketplace_worker;
grant usage on all sequences in schema public to marketplace_app, marketplace_worker;
grant delete on saved_property, saved_search, comparison_item, account_block, passkey, rate_limit, request_key to marketplace_app;
grant delete on sign_in_code, rate_limit, request_key to marketplace_worker;
revoke update on audit_event, consent, price_history, offer_event, property_change from marketplace_app, marketplace_worker;

create function current_account() returns uuid language sql stable as $$
  select nullif(current_setting('app.account_id', true), '')::uuid
$$;

create function staff_may_open(kind text, item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff_access
    where staff_id = current_account() and subject_type = kind and subject_id = item and expires_at > now()
  )
$$;

-- Only a reviewer or administrator can open an item, and only for themselves.
create function is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_role where account_id = current_account() and role in ('reviewer', 'admin'))
$$;
alter table staff_access enable row level security;
revoke update on staff_access from marketplace_app, marketplace_worker;
create policy own_access_read on staff_access for select to marketplace_app using (staff_id = current_account());
create policy reviewer_opens on staff_access for insert to marketplace_app
  with check (staff_id = current_account() and is_reviewer());

alter table document     enable row level security;
alter table conversation enable row level security;
alter table message      enable row level security;

create policy worker_all on document     to marketplace_worker using (true) with check (true);
create policy worker_all on conversation to marketplace_worker using (true) with check (true);
create policy worker_all on message      to marketplace_worker using (true) with check (true);

create policy own_document on document to marketplace_app
  using (account_id = current_account() or staff_may_open('document', id))
  with check (account_id = current_account());

create policy members_read on conversation for select to marketplace_app
  using (current_account() in (buyer_id, seller_id) or staff_may_open('conversation', id));
create policy buyer_starts on conversation for insert to marketplace_app
  with check (buyer_id = current_account());
create policy members_update on conversation for update to marketplace_app
  using (current_account() in (buyer_id, seller_id))
  with check (current_account() in (buyer_id, seller_id));

create policy members_read on message for select to marketplace_app
  using (exists (select 1 from conversation c where c.id = conversation_id));
create policy members_send on message for insert to marketplace_app
  with check (
    sender_id = current_account()
    and exists (select 1 from conversation c where c.id = conversation_id and current_account() in (c.buyer_id, c.seller_id))
  );
