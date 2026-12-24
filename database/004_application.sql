-- Columns, tables and indexes the application needs beyond the first design.

do $$
begin
  if show_trgm('टेकारी') = '{}' then
    raise exception 'This database ignores Hindi letters in search. Create it with a UTF-8 locale, not C.';
  end if;
end $$;

-- Accounts ------------------------------------------------------------------

alter table account add column quiet_from int not null default 21 check (quiet_from between 0 and 23);
alter table account add column quiet_to int not null default 8 check (quiet_to between 0 and 23);

alter table verification add column document_id uuid references document(id);
alter table verification add column checked_by uuid references account(id);
alter table verification add column note text;
create index verification_waiting on verification (created_at) where result = 'pending';

create table passkey_challenge (
  challenge  text primary key,
  account_id uuid references account(id),
  expires_at timestamptz not null
);

create table push_subscription (
  endpoint   text primary key,
  account_id uuid not null references account(id),
  keys       jsonb not null,
  created_at timestamptz not null default now()
);
create index push_subscription_account on push_subscription (account_id);

alter table notification add column read_at timestamptz;
alter table notification add column topic text not null default 'service';
create index notification_account on notification (account_id, created_at desc);
create index notification_unsent on notification (created_at) where sent_at is null;

-- Places --------------------------------------------------------------------

alter table locality add column latitude double precision;
alter table locality add column longitude double precision;
alter table locality add column radius_km numeric(5, 2) not null default 3 check (radius_km > 0);
alter table locality add column search_keys text not null default '';
comment on column locality.search_keys is 'Every name reduced to the sounds shared by Hindi and English spellings.';
create index locality_search_keys on locality using gin (search_keys gin_trgm_ops);

create table state_interest (
  account_id uuid not null references account(id),
  state_code text not null,
  created_at timestamptz not null default now(),
  primary key (account_id, state_code)
);

-- Properties and offers -----------------------------------------------------

alter table property add column private_unit text check (length(private_unit) <= 60);
comment on column property.private_unit is 'Flat or door number. Shown only after a confirmed visit.';
create index property_identity_lookup on property_identity (property_id, kind);

create table property_correction (
  id           uuid primary key default uuidv7(),
  property_id  uuid not null references property(id),
  requested_by uuid not null references account(id),
  proposed     jsonb not null,
  reason       text not null,
  result       check_result not null default 'pending',
  decided_by   uuid references account(id),
  decided_at   timestamptz,
  note         text,
  created_at   timestamptz not null default now(),
  check (decided_by is distinct from requested_by)
);
create index property_correction_waiting on property_correction (created_at) where result = 'pending';

alter table offer add column tribal_land text check (tribal_land in ('no', 'yes', 'unknown'));
create index offer_fresh on offer (availability_confirmed_at desc, id) where status = 'live';

-- What was checked for an offer. A staff decision has decided_by and is never overwritten by a program.
create table offer_check (
  offer_id   uuid not null references offer(id),
  kind       text not null check (kind in ('identity', 'role', 'authority', 'location', 'duplicate', 'media', 'words', 'tribal_land', 'rera', 'live_video', 'dispute')),
  result     check_result not null default 'pending',
  reason     text,
  decided_by uuid references account(id),
  updated_at timestamptz not null default now(),
  primary key (offer_id, kind)
);
create index offer_check_waiting on offer_check (updated_at) where result = 'pending';

create table offer_day (
  offer_id uuid not null references offer(id),
  day      date not null default current_date,
  views    int not null default 0,
  contacts int not null default 0,
  primary key (offer_id, day)
);

alter table authority add column owner_contact_hash bytea;
alter table authority add column note text;
create index authority_owner on authority (owner_contact_hash) where owner_contact_hash is not null;
create index authority_waiting on authority (created_at) where result = 'pending';

-- Files ---------------------------------------------------------------------

alter table media add column uploaded_bytes bigint not null default 0 check (uploaded_bytes >= 0);
alter table media add column variants jsonb not null default '[]';
alter table media add column label text check (length(label) <= 60);
alter table media add column hotspots jsonb not null default '[]';
alter table media add column private_details jsonb;
comment on column media.private_details is 'Original position and time from the file. Used for checks and never shown.';
create index media_picture on media (picture_hash) where picture_hash is not null;

alter table document add column uploaded_bytes bigint not null default 0 check (uploaded_bytes >= 0);
alter table document add column bytes bigint not null default 0 check (bytes >= 0);
alter table document add column content_type text;
alter table document add column rejected_reason text;

-- A reviewer cannot change papers, only start the countdown to their deletion.
create function set_document_end(target uuid, days int) returns void
language sql security definer set search_path = public as $$
  update document set delete_after = now() + make_interval(days => days) where id = target and is_reviewer()
$$;

-- Conversations -------------------------------------------------------------

create index conversation_offer on conversation (offer_id);
create index visit_conversation on visit (conversation_id);
create index call_conversation on call_record (conversation_id, started_at desc);
alter table message add column details jsonb not null default '{}';

-- A sender is a member, so order numbers come from the conversation they already hold.
create function next_message(target uuid) returns bigint language sql as $$
  update conversation set last_sequence = last_sequence + 1 where id = target returning last_sequence
$$;

-- A visitor with a private safety link has no account, so this reads only what the link may show.
create function shared_visit(hash bytea)
returns table (starts_at timestamptz, status text, first_name text, address text, latitude double precision, longitude double precision)
language sql stable security definer set search_path = public as $$
  select v.starts_at, v.status, split_part(other.display_name, ' ', 1), p.typed_address, p.latitude, p.longitude
  from visit_share s
  join visit v on v.id = s.visit_id
  join conversation c on c.id = v.conversation_id
  join offer o on o.id = c.offer_id
  join property p on p.id = o.property_id
  join account other on other.id = case when c.buyer_id = s.account_id then c.seller_id else c.buyer_id end
  where s.token_hash = hash and s.expires_at > now() and v.status = 'confirmed'
$$;

-- Complaints ----------------------------------------------------------------

alter table complaint add column follow_hash bytea;
comment on column complaint.follow_hash is 'Lets a visitor without an account follow their own report.';
alter table complaint add column escalated_at timestamptz;
alter table complaint add column decided_by uuid references account(id);
create index complaint_subject on complaint (subject_type, subject_id);

create sequence invoice_number;

-- Database access -----------------------------------------------------------

grant select, insert, update on
  passkey_challenge, push_subscription, state_interest, property_correction, offer_check, offer_day
  to marketplace_app, marketplace_worker;
grant delete on media, rate_limit, visit_share, passkey_challenge, push_subscription, offer_check
  to marketplace_app, marketplace_worker;
grant delete on document, notification, session to marketplace_worker;
grant usage on sequence invoice_number to marketplace_app, marketplace_worker;
grant execute on function next_message(uuid), shared_visit(bytea), set_document_end(uuid, int) to marketplace_app;
