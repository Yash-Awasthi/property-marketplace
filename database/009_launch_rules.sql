-- Everything the repairs of the launch need. Only adds, so the program before it still runs. Requires 001 to 008.

-- Accounts ------------------------------------------------------------------

alter table account add column notice_language text check (notice_language in ('hi', 'en'));
alter table account add column delete_after timestamptz;
alter table account add column restricted_reason text;
alter table account add column restricted_until timestamptz;
comment on column account.delete_after is 'The person asked to be deleted. Signing in before this time stops it.';
grant select (notice_language, delete_after, restricted_reason, restricted_until) on account to marketplace_app;
create index account_leaving on account (delete_after) where delete_after is not null;

alter table session add column fresh_until timestamptz;
alter table session add column scope text not null default 'full' check (scope in ('full', 'appeal'));

create table contact_change (
  id            uuid primary key default uuidv7(),
  account_id    uuid not null references account(id),
  kind          text not null check (kind in ('phone', 'email')),
  new_hash      bytea not null,
  new_encrypted bytea not null,
  code_hash     bytea not null,
  code_ends_at  timestamptz not null,
  attempts      int not null default 0 check (attempts between 0 and 5),
  -- Lets the old contact stop the change without signing in.
  stop_hash     bytea unique,
  confirmed_at  timestamptz,
  waiting_until timestamptz,
  stopped_at    timestamptz,
  done_at       timestamptz,
  created_at    timestamptz not null default now(),
  check (waiting_until is null or confirmed_at is not null),
  check (stopped_at is null or done_at is null)
);
create index contact_change_account on contact_change (account_id, created_at desc);
create index contact_change_waiting on contact_change (waiting_until) where stopped_at is null and done_at is null;

create table account_storage (
  account_id uuid primary key references account(id),
  bytes      bigint not null default 0 check (bytes >= 0),
  day        date not null default current_date,
  day_bytes  bigint not null default 0 check (day_bytes >= 0)
);

alter table data_request add column result text check (result in ('applied', 'refused'));
alter table data_request add column decided_by uuid references account(id);
alter table data_request add column note text;
alter table data_request add column file_key text;
alter table data_request add column file_ready_at timestamptz;
alter table data_request add column file_ends_at timestamptz;
alter table data_request add column left_out jsonb;

-- Checks --------------------------------------------------------------------

alter table offer_check drop constraint offer_check_kind_check;
alter table offer_check add constraint offer_check_kind_check check (kind in (
  'identity', 'role', 'authority', 'location', 'duplicate', 'media', 'words', 'tribal_land', 'rera', 'live_video', 'site_visit', 'dispute'));
alter table offer_check add column evidence bytea;
alter table offer_check add column decided_at timestamptz;
alter table offer_check add column expires_at timestamptz;
comment on column offer_check.evidence is 'Mark of the facts that were looked at. A staff decision counts only while it is the same.';

-- No foreign key: the paper itself is deleted earlier than the decision.
alter table verification add column reviewed_document_id uuid;
alter table verification add column revoked_at timestamptz;
alter table verification add column revoked_by uuid references account(id);
alter table verification add column revoke_reason text;
alter table authority add column reviewed_document_id uuid;
alter table authority add column revoked_by uuid references account(id);
alter table authority add column revoke_reason text;
alter table authority add column expires_at timestamptz;
alter table authority add column asked_at timestamptz;
alter table authority add column ends_at timestamptz;
comment on column authority.ends_at is 'A request to an owner that has no answer by then is closed.';
create index authority_asked on authority (owner_contact_hash, asked_at) where asked_at is not null;
alter table offer_paper add column reviewed_document_id uuid;
alter table offer_paper add column revoked_at timestamptz;
alter table offer_paper add column revoked_by uuid references account(id);
alter table offer_paper add column revoke_reason text;

alter table live_video_check add column proposed_times timestamptz[] not null default '{}';
alter table live_video_check add column accepted_at timestamptz;
alter table live_video_check add column cancelled_at timestamptz;
alter table live_video_check add column cancelled_by uuid references account(id);
alter table live_video_check add column expires_at timestamptz;
alter table live_video_check add column position jsonb;
alter table live_video_check add column note text;

alter table site_visit add column proposed_times timestamptz[] not null default '{}';
alter table site_visit add column accepted_at timestamptz;
alter table site_visit add column cancelled_at timestamptz;
alter table site_visit add column cancelled_by uuid references account(id);
alter table site_visit add column result check_result not null default 'pending';
alter table site_visit add column note text;
alter table site_visit add column accuracy_m numeric(8, 1) check (accuracy_m >= 0);
alter table site_visit add column expires_at timestamptz;
create index site_visit_offer on site_visit (offer_id, created_at desc);
create index live_video_check_offer on live_video_check (offer_id, created_at desc);

-- Properties and offers -----------------------------------------------------

alter table property add column project_name text check (length(trim(project_name)) between 1 and 120);
alter table property add column public_until timestamptz;
comment on column property.public_until is 'After the last approved offer a page without address, pin and photos stays until then.';

create or replace function record_property_change() returns trigger language plpgsql as $$
begin
  if (new.latitude, new.longitude, new.typed_address, new.pin_code, new.area_sqft, new.boundary_geojson, new.status, new.merged_into)
     is distinct from (old.latitude, old.longitude, old.typed_address, old.pin_code, old.area_sqft, old.boundary_geojson, old.status, old.merged_into) then
    insert into property_change (property_id, changed_by, before, after) values (
      new.id,
      nullif(current_setting('app.account_id', true), '')::uuid,
      jsonb_build_object('latitude', old.latitude, 'longitude', old.longitude, 'address', old.typed_address, 'pin_code', old.pin_code, 'area', old.area_sqft, 'boundary', old.boundary_geojson, 'status', old.status, 'merged_into', old.merged_into),
      jsonb_build_object('latitude', new.latitude, 'longitude', new.longitude, 'address', new.typed_address, 'pin_code', new.pin_code, 'area', new.area_sqft, 'boundary', new.boundary_geojson, 'status', new.status, 'merged_into', new.merged_into)
    );
  end if;
  return null;
end $$;

-- What each seller said about the place. The public facts come from the first one whose right was proved.
create table property_submission (
  id          uuid primary key default uuidv7(),
  property_id uuid not null references property(id),
  account_id  uuid not null references account(id),
  offer_id    uuid references offer(id),
  facts       jsonb not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index property_submission_property on property_submission (property_id, created_at);

alter table offer add column public_place_agreed_at timestamptz;
alter table offer add column public_place_text text;
comment on column offer.public_place_text is 'Version of the text the seller agreed to. Without it no exact place is shown.';
alter table offer add constraint public_place_is_complete check ((public_place_agreed_at is null) = (public_place_text is null));

-- A seller says the property is sold, and the owner who agreed to the offer is asked.
create table sale_report (
  id          uuid primary key default uuidv7(),
  offer_id    uuid not null references offer(id),
  reported_by uuid not null references account(id),
  owner_id    uuid not null references account(id),
  reason      text not null check (reason in ('sold', 'let')),
  answer_by   timestamptz not null,
  answer      text check (answer in ('yes', 'no')),
  answered_at timestamptz,
  created_at  timestamptz not null default now(),
  check (reported_by <> owner_id),
  check ((answer is null) = (answered_at is null))
);
create unique index sale_report_open on sale_report (offer_id) where answer is null;
create index sale_report_owner on sale_report (owner_id) where answer is null;

-- One row for each visitor and day, so that a view counts once. Deleted after two days.
create table offer_view (
  offer_id uuid not null references offer(id),
  day      date not null default current_date,
  visitor  bytea not null,
  primary key (offer_id, day, visitor)
);
create index offer_view_day on offer_view (day);

-- Places and state rules ----------------------------------------------------

create table place_import (
  id           bigint generated always as identity primary key,
  kind         text not null check (kind in ('locality', 'landmark')),
  file_name    text not null check (length(file_name) between 1 and 200),
  rows         jsonb not null,
  differences  jsonb not null default '{}',
  requested_by uuid not null references account(id),
  approved_by  uuid references account(id),
  created_at   timestamptz not null default now(),
  applied_at   timestamptz,
  refused_at   timestamptz,
  undone_at    timestamptz,
  constraint import_needs_second_person check (approved_by is distinct from requested_by),
  check (applied_at is null or approved_by is not null)
);
alter table locality add column kind text not null default 'locality' check (kind in ('state', 'district', 'city', 'locality'));
alter table locality add column parent_id uuid references locality(id);
alter table locality add column import_id bigint references place_import(id);
alter table locality add column provisional boolean not null default false;
alter table locality add column pin_codes text[] not null default '{}';
alter table locality add constraint not_inside_itself check (parent_id is distinct from id);
create index locality_parent on locality (parent_id);
create index locality_import on locality (import_id) where import_id is not null;
alter table place add column import_id bigint references place_import(id);
create index place_import_rows on place (import_id) where import_id is not null;

alter table state_rule_set add column proposed_by uuid references account(id);
alter table state_rule_set add column approved_by uuid references account(id);
alter table state_rule_set add column approved_at timestamptz;
alter table state_rule_set add constraint opening_needs_second_person check (
  approved_by is null or approved_by is distinct from proposed_by);
alter table state_rule_set add constraint opening_is_approved check (
  not open_to_public or proposed_by is null or approved_by is not null);

-- Files ---------------------------------------------------------------------

alter table media add column screening text check (screening in ('waiting', 'clear', 'doubtful', 'bad'));
alter table media add column screened_at timestamptz;
alter table media add column screened_by uuid references account(id);
alter table media add column altered_found boolean not null default false;
alter table media add column hidden_until timestamptz;
alter table media add column hidden_reason text;
alter table media add column hidden_by uuid references account(id);
comment on column media.altered_found is 'We found marks of editing. The seller cannot take this label away.';
comment on column media.hidden_until is 'Taken down. It can be shown again until then, and is deleted afterwards.';
-- Two hashes that differ in three bits or fewer share at least one of four parts.
alter table media add column picture_parts int[] generated always as (case when picture_hash is not null then array[
  (picture_hash & 65535)::int, ((picture_hash >> 16) & 65535)::int + 65536,
  ((picture_hash >> 32) & 65535)::int + 131072, ((picture_hash >> 48) & 65535)::int + 196608] end) stored;
create index media_picture_parts on media using gin (picture_parts);
create index media_screening on media (created_at) where screening in ('waiting', 'doubtful');
create index media_hidden on media (hidden_until) where hidden_until is not null;

alter table document add column look_first boolean not null default false;
comment on column document.look_first is 'The reader was not sure about an identity number. A person looks before anything else.';

-- Conversations, calls and visits -------------------------------------------

alter table conversation add column last_message_at timestamptz;
update conversation c set last_message_at = (select max(m.sent_at) from message m where m.conversation_id = c.id);
create index conversation_buyer_last  on conversation (buyer_id, last_message_at desc nulls last, id);
create index conversation_seller_last on conversation (seller_id, last_message_at desc nulls last, id);
create or replace function next_message(target uuid) returns bigint language sql as $$
  update conversation set last_sequence = last_sequence + 1, last_message_at = now() where id = target returning last_sequence
$$;

alter table visit drop constraint visit_status_check;
alter table visit add constraint visit_status_check
  check (status in ('proposed', 'confirmed', 'cancelled', 'completed', 'no_show', 'disputed'));
alter table visit add column seller_said text check (seller_said in ('yes', 'no'));
alter table visit add column buyer_said text check (buyer_said in ('yes', 'no'));
alter table visit add column said_at timestamptz;
create index visit_said on visit (said_at) where status = 'confirmed' and said_at is not null;

alter table call_record alter column conversation_id drop not null;
alter table call_record add column live_video_check_id uuid references live_video_check(id);
alter table call_record add constraint call_has_one_subject check (num_nonnulls(conversation_id, live_video_check_id) = 1);
alter table call_record add column last_sign_at timestamptz;
alter table call_record drop constraint call_record_outcome_check;
alter table call_record add constraint call_record_outcome_check
  check (outcome in ('ringing', 'answered', 'missed', 'declined', 'failed', 'cancelled', 'ended'));
create index call_open on call_record (started_at) where ended_at is null;
create index call_live_video on call_record (live_video_check_id) where live_video_check_id is not null;

alter table review add column hidden_at timestamptz;
alter table review add column hidden_by uuid references account(id);
alter table review add column reply_hidden_at timestamptz;
alter table review add column reply_hidden_reason text;
create index review_subject on review (subject_id, created_at desc) where hidden_at is null;

-- Complaints and staff work -------------------------------------------------

alter table complaint drop constraint complaint_subject_type_check;
alter table complaint add constraint complaint_subject_type_check
  check (subject_type in ('property', 'offer', 'account', 'message', 'media', 'review', 'service'));
alter table complaint add column group_id uuid references complaint(id);
alter table complaint add column urgent_lowered_by uuid references account(id);
alter table complaint add column urgent_lowered_reason text;
alter table complaint add constraint lowering_has_a_reason
  check ((urgent_lowered_by is null) = (urgent_lowered_reason is null));
create index complaint_group on complaint (group_id) where group_id is not null;

create table complaint_file (
  complaint_id uuid not null references complaint(id) on delete cascade,
  document_id  uuid not null references document(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (complaint_id, document_id)
);
create index complaint_file_document on complaint_file (document_id);

create table queue_claim (
  queue    text not null check (length(queue) between 1 and 60),
  case_id  uuid not null,
  staff_id uuid not null references account(id),
  ends_at  timestamptz not null,
  primary key (queue, case_id),
  check (ends_at <= now() + interval '2 hours')
);
create index queue_claim_staff on queue_claim (staff_id, ends_at);

alter table staff_access add column verification_id uuid references verification(id);
alter table staff_access add column authority_id uuid references authority(id);
alter table staff_access add column offer_paper_id uuid references offer_paper(id);
alter table staff_access add column legal_order_id uuid references legal_order(id);

-- Whether a report by somebody else names this chat or paper.
create function complaint_names(report uuid, staff uuid, item_kind text, item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from complaint r
    where r.id = report and r.raised_by is distinct from staff and case item_kind
      when 'conversation' then r.conversation_id = item
        or (r.subject_type = 'message' and exists (select 1 from message m where m.id = r.subject_id and m.conversation_id = item))
      else exists (select 1 from complaint_file f where f.complaint_id = r.id and f.document_id = item)
        or (r.subject_type = 'account' and exists (select 1 from document d where d.id = item and d.account_id = r.subject_id))
        or (r.subject_type in ('offer', 'property') and exists (
          select 1 from offer o
          where r.subject_id in (o.id, o.property_id) and (
            exists (select 1 from authority a where a.offer_id = o.id and a.document_id = item)
            or exists (select 1 from offer_paper p where p.offer_id = o.id and p.document_id = item)
            or exists (select 1 from verification v where v.account_id = o.seller_id and v.document_id = item))))
        or (r.subject_type = 'message' and exists (
          select 1 from message m where m.id = r.subject_id and m.kind = 'document' and m.details ->> 'documentId' = item::text))
    end
  )
$$;

create function order_names(target uuid, item_kind text, item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from legal_order l
    where l.id = target and l.decided_at is null and case item_kind
      when 'conversation' then (l.subject_type = 'conversation' and l.subject_id = item)
        or (l.subject_type = 'account' and exists (select 1 from conversation c where c.id = item and l.subject_id in (c.buyer_id, c.seller_id)))
      else (l.subject_type = 'account' and exists (select 1 from document d where d.id = item and d.account_id = l.subject_id))
        or (l.subject_type in ('offer', 'property') and exists (
          select 1 from offer o
          where l.subject_id in (o.id, o.property_id) and (
            exists (select 1 from authority a where a.offer_id = o.id and a.document_id = item)
            or exists (select 1 from offer_paper p where p.offer_id = o.id and p.document_id = item))))
    end
  )
$$;

-- A private thing opens only for a case that names it. An older program names no case, so a waiting check is looked up.
create function staff_access_needs_case() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.subject_type = 'document' and num_nonnulls(new.complaint_id, new.verification_id, new.authority_id, new.offer_paper_id, new.legal_order_id) = 0 then
    select v.id into new.verification_id from verification v
      where v.document_id = new.subject_id and v.result = 'pending' and v.account_id <> new.staff_id limit 1;
    if new.verification_id is null then
      select a.id into new.authority_id from authority a join offer o on o.id = a.offer_id
        where a.document_id = new.subject_id and a.result = 'pending' and o.seller_id <> new.staff_id limit 1;
    end if;
    if new.verification_id is null and new.authority_id is null then
      select p.id into new.offer_paper_id from offer_paper p join offer o on o.id = p.offer_id
        where p.document_id = new.subject_id and p.result = 'pending' and o.seller_id <> new.staff_id limit 1;
    end if;
  end if;
  if not coalesce(case
    when new.complaint_id is not null then complaint_names(new.complaint_id, new.staff_id, new.subject_type, new.subject_id)
    when new.legal_order_id is not null then order_names(new.legal_order_id, new.subject_type, new.subject_id)
    when new.subject_type <> 'document' then false
    when new.verification_id is not null then exists (select 1 from verification v
      where v.id = new.verification_id and v.document_id = new.subject_id and v.result = 'pending' and v.account_id <> new.staff_id)
    when new.authority_id is not null then exists (select 1 from authority a join offer o on o.id = a.offer_id
      where a.id = new.authority_id and a.document_id = new.subject_id and a.result = 'pending' and o.seller_id <> new.staff_id)
    when new.offer_paper_id is not null then exists (select 1 from offer_paper p join offer o on o.id = p.offer_id
      where p.id = new.offer_paper_id and p.document_id = new.subject_id and p.result = 'pending' and o.seller_id <> new.staff_id)
  end, false) then
    raise exception 'no open case names this item' using errcode = 'check_violation', constraint = 'staff_access_case';
  end if;
  return new;
end $$;
create trigger staff_access_case before insert on staff_access for each row execute function staff_access_needs_case();
-- Rows from before this rule stay as they are.
alter table staff_access add constraint one_case
  check (num_nonnulls(complaint_id, verification_id, authority_id, offer_paper_id, legal_order_id) = 1) not valid;

-- Notices, jobs and searches ------------------------------------------------

alter table notification add column result text check (result in ('sent', 'no_address', 'not_set_up', 'given_up', 'uncertain'));
alter table notification add column handed_over_at timestamptz;
alter table notification add column claimed_until timestamptz;
create index notification_unread on notification (account_id) where channel = 'site' and read_at is null;
create index notification_waiting on notification (channel, coalesce(next_try_at, created_at)) where sent_at is null and result is null;

alter table system_run add column started_at timestamptz;
alter table system_run add column finished_at timestamptz;
alter table system_run add column marker text;
alter table system_run add column error text;

alter table saved_search add column seen_until timestamptz;
alter table saved_search add column consent_at timestamptz;
create index offer_published on offer (published_at, id) where status = 'live';

alter table professional add column contact_encrypted bytea;
alter table professional add column states text[] not null default '{}';
alter table professional add column languages text[] not null default '{}';
alter table professional add column licence_ends_at date;
alter table referral add column facts jsonb not null default '{}';
alter table referral add column consent_at timestamptz;
alter table referral add column sent_at timestamptz;
alter table referral add column answered_at timestamptz;
alter table referral add column answer_hash bytea unique;
alter table referral add column answer_ends_at timestamptz;

-- Database access -----------------------------------------------------------

alter table contact_change      enable row level security;
alter table property_submission enable row level security;
create policy own_change on contact_change to marketplace_app
  using (account_id = current_account()) with check (account_id = current_account());
create policy worker_all on contact_change to marketplace_worker using (true) with check (true);
create policy own_submission on property_submission to marketplace_app
  using (account_id = current_account() or is_reviewer()) with check (account_id = current_account() or is_reviewer());
create policy worker_all on property_submission to marketplace_worker using (true) with check (true);

-- The old contact stops a change by the link it was sent, without a session.
create function stop_contact_change(hash bytea) returns uuid
language sql security definer set search_path = public as $$
  update contact_change set stopped_at = now()
  where stop_hash = hash and stopped_at is null and done_at is null and waiting_until > now()
  returning account_id
$$;

grant select, insert, update on
  contact_change, account_storage, property_submission, sale_report, offer_view, place_import, complaint_file, queue_claim
  to marketplace_app, marketplace_worker;
grant delete on queue_claim, complaint_file, locality, place to marketplace_app;
-- The worker ends every table by its period.
grant delete on
  contact_change, account_storage, property_submission, sale_report, offer_view, complaint_file, queue_claim,
  conversation, visit, call_record, recording, review, saved_property, saved_search, comparison_item, state_interest,
  account_block, notification_choice, passkey, property_correction, match_decision, fraud_signal, complaint,
  complaint_reply, complaint_appeal, verification, authority, offer_paper, offer_day, live_video_check, site_visit,
  staff_access, data_request, referral, land_record, consent, price_history, offer_event, property_change
  to marketplace_worker;
grant usage on all sequences in schema public to marketplace_app, marketplace_worker;

-- Functions are open to every role until this is said.
revoke execute on function
  staff_may_open(text, uuid), is_reviewer(), set_document_end(uuid, int), shared_visit(bytea), next_message(uuid),
  current_account(), complaint_names(uuid, uuid, text, uuid), order_names(uuid, text, uuid), staff_access_needs_case(),
  stop_contact_change(bytea), refuse_change(), record_offer_history(), record_property_change(), review_needs_visit(),
  refund_within_payment() from public;
grant execute on function
  staff_may_open(text, uuid), is_reviewer(), set_document_end(uuid, int), shared_visit(bytea), stop_contact_change(bytea),
  complaint_names(uuid, uuid, text, uuid), order_names(uuid, text, uuid)
  to marketplace_app;
grant execute on function current_account(), next_message(uuid) to marketplace_app, marketplace_worker;
