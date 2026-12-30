-- Photos and a short video made at the property through a link that works once. They prove the place to staff and are
-- never public.

create table capture (
  id          uuid primary key default uuidv7(),
  offer_id    uuid not null references offer(id),
  token_hash  bytea not null unique,
  -- Said aloud in the video, so that an old one cannot be shown.
  code        text not null check (code ~ '^\d{4}$'),
  made_by     uuid not null references account(id),
  expires_at  timestamptz not null,
  sent_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index capture_offer on capture (offer_id, created_at desc);
create index capture_made_by on capture (made_by);

create table capture_file (
  id            uuid primary key default uuidv7(),
  capture_id    uuid not null references capture(id),
  kind          text not null check (kind in ('photo', 'video')),
  storage_key   text not null,
  content_type  text not null,
  latitude      double precision not null check (latitude between -90 and 90),
  longitude     double precision not null check (longitude between -180 and 180),
  accuracy_m    double precision not null check (accuracy_m >= 0),
  created_at    timestamptz not null default now()
);
create index capture_file_capture on capture_file (capture_id, created_at);

grant select, insert, update on capture, capture_file to marketplace_app, marketplace_worker;
grant delete on capture, capture_file to marketplace_worker;
grant delete on capture_file to marketplace_app;
comment on table capture is 'private';
comment on table capture_file is 'private';
do $$
declare t text;
begin
  foreach t in array array['capture', 'capture_file'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t);
    execute format('create policy staff_read on %I for select to marketplace_app using ((select is_staff()))', t);
  end loop;
end $$;
create policy own_read on capture for select to marketplace_app using (made_by = (select current_account()));
create policy own_read on capture_file for select to marketplace_app
  using (capture_id in (select id from capture where made_by = (select current_account())));

-- Why a reviewer asked for a capture, when, and when an owner answered for the property with their account.
alter table offer add column capture_asked text check (length(btrim(capture_asked)) between 3 and 1000);
alter table offer add column capture_asked_at timestamptz;
alter table offer add column capture_answered_at timestamptz;
alter table offer add constraint capture_asked_has_a_time check ((capture_asked is null) = (capture_asked_at is null));

alter table offer_check drop constraint offer_check_kind_check;
alter table offer_check add constraint offer_check_kind_check check (kind in (
  'identity', 'role', 'authority', 'location', 'duplicate', 'media', 'words', 'tribal_land', 'rera', 'live_video', 'site_visit',
  'capture', 'dispute', 'approval'));

-- A report can be about the seller, about an offer or about one picture of it.
create function about_seller(subject uuid, who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select subject = who or exists (select 1 from offer where id = subject and seller_id = who)
    or exists (select 1 from media m join offer o on o.id = m.offer_id where m.id = subject and o.seller_id = who)
$$;
revoke execute on function about_seller(uuid, uuid) from public;
grant execute on function about_seller(uuid, uuid) to marketplace_app, marketplace_worker;
create or replace function confirmed_deals(who uuid) returns table (deals int, by_paper boolean)
language sql stable security definer set search_path = public as $$
  with since as (
    select max(c.resolved_at) as at from complaint c
    where c.outcome = 'upheld' and c.category in ('fraud', 'fake_listing', 'already_sold', 'wrong_details', 'false_photo')
      and about_seller(c.subject_id, who)
  ), good as (
    select d.id, d.buyer_id, d.by_paper, o.property_id from deal d join offer o on o.id = d.offer_id, since
    where d.seller_id = who and d.counts and (since.at is null or d.confirmed_at > since.at)
  ), apart as (
    select g.* from good g where g.buyer_id is null or not exists (
      select 1 from fraud_signal s where s.kind = 'linked_accounts' and not s.was_wrong
        and strpos(s.fingerprint, g.buyer_id::text) > 0
        and (strpos(s.fingerprint, who::text) > 0
          or exists (select 1 from good other where other.buyer_id < g.buyer_id and strpos(s.fingerprint, other.buyer_id::text) > 0)))
  )
  select count(distinct coalesce(buyer_id, property_id))::int, coalesce(bool_or(apart.by_paper), false) from apart
$$;

-- A picture says "being checked" while a report that it is false is open. One person with a checked identity is enough,
-- or two others. Strangers without an account, and the sellers of the same property, change nothing.
create function picture_in_doubt(picture uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(bool_or(known) or count(distinct raised_by) >= 2, false) from (
    select c.raised_by, exists (select 1 from verification v where v.account_id = c.raised_by and v.kind = 'identity'
      and v.result = 'passed' and v.revoked_at is null and coalesce(v.expires_at > now(), true)) as known
    from complaint c
    where c.subject_type = 'media' and c.subject_id = picture and c.category in ('false_photo', 'fake_listing')
      and c.resolved_at is null and c.raised_by is not null
      and not exists (select 1 from media m join offer o on o.id = m.offer_id join offer s on s.property_id = o.property_id
        where m.id = picture and s.seller_id = c.raised_by)) reports
$$;
revoke execute on function picture_in_doubt(uuid) from public;
grant execute on function picture_in_doubt(uuid) to marketplace_app, marketplace_worker;
