-- A person approves each listing before it is public, until its seller has earned trust with confirmed deals.

alter table offer_check drop constraint offer_check_kind_check;
alter table offer_check add constraint offer_check_kind_check check (kind in (
  'identity', 'role', 'authority', 'location', 'duplicate', 'media', 'words', 'tribal_land', 'rera', 'live_video', 'site_visit', 'dispute', 'approval'));
alter table offer add column waiting_description text check (length(waiting_description) <= 5000);
alter table offer add column approved_price_paise bigint check (approved_price_paise > 0);
create index offer_waiting_text on offer (updated_at) where waiting_description is not null;
comment on column offer.waiting_description is 'A new text of a public listing. The old one stays until a reviewer has read it.';
comment on column offer.approved_price_paise is 'The last price that was approved or shown to a reviewer. A large step from it is a case for a person.';

alter table fraud_signal drop constraint fraud_signal_kind_check;
alter table fraud_signal add constraint fraud_signal_kind_check check (kind in (
  'odd_price', 'same_message', 'same_number', 'same_paper', 'linked_accounts', 'false_sales', 'far_area', 'price_jump', 'deal_disputed'));

-- What was sold or let, and who says so. Only a deal that counts gives trust.
create table deal (
  id              uuid primary key default uuidv7(),
  offer_id        uuid not null references offer(id),
  seller_id       uuid not null references account(id),
  conversation_id uuid references conversation(id),
  buyer_id        uuid references account(id),
  reason          text not null check (reason in ('sold', 'let')),
  seller_said     text check (seller_said in ('yes', 'no')),
  buyer_said      text check (buyer_said in ('yes', 'no')),
  by_paper        boolean not null default false,
  confirmed_at    timestamptz,
  counts          boolean not null default false,
  created_at      timestamptz not null default now(),
  constraint deal_of_two check (buyer_id <> seller_id),
  constraint deal_buyer_has_a_chat check ((buyer_id is null) = (conversation_id is null)),
  constraint deal_counts_when_confirmed check (not counts or (confirmed_at is not null and seller_said is distinct from 'no'))
);
create unique index deal_once on deal (offer_id, buyer_id) nulls not distinct;
create index deal_seller on deal (seller_id);
create index deal_buyer on deal (buyer_id) where buyer_id is not null;
create index deal_conversation on deal (conversation_id) where conversation_id is not null;
comment on table deal is 'private';
comment on column deal.counts is 'Proven by a paper, or by a buyer with a checked phone who visited. Three such deals make a verified seller.';
alter table deal enable row level security;
create policy system_all on deal to marketplace_app using ((select acting_system())) with check ((select acting_system()));
create policy own_deal on deal for select to marketplace_app
  using (seller_id = (select current_account()) or buyer_id = (select current_account()));
create policy staff_reads on deal for select to marketplace_app using ((select is_staff()));
create policy worker_all on deal to marketplace_worker using (true) with check (true);
grant select, insert, update on deal to marketplace_app;
grant select, insert, update, delete on deal to marketplace_worker;

-- The confirmed deals of a person since the last false listing. One buyer counts once, and two linked people not at all.
create function confirmed_deals(who uuid) returns table (deals int, by_paper boolean)
language sql stable security definer set search_path = public as $$
  with since as (
    select max(c.resolved_at) as at from complaint c
    where c.outcome = 'upheld' and c.category in ('fraud', 'fake_listing', 'already_sold', 'wrong_details')
      and (c.subject_id = who or c.subject_id in (select id from offer where seller_id = who))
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
-- The program cannot read who has a phone, only whether this deal is proven by its buyer.
create function buyer_proves(chat uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation c join account a on a.id = c.buyer_id and a.phone_hash is not null
    join visit v on v.conversation_id = c.id and v.status = 'completed' where c.id = chat)
$$;
create function verified_seller(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select deals >= 3 and by_paper from confirmed_deals(who)
$$;
-- A stolen account with the mark of trust would otherwise publish at once.
create function trusted_seller(who uuid, new_contact_days int) returns boolean
language sql stable security definer set search_path = public as $$
  select verified_seller(who) and not exists (
    select 1 from contact_change c where c.account_id = who and c.done_at > now() - make_interval(days => new_contact_days))
$$;
revoke all on function trusted_seller(uuid, int), buyer_proves(uuid), confirmed_deals(uuid), verified_seller(uuid) from public;
grant execute on function trusted_seller(uuid, int), buyer_proves(uuid), confirmed_deals(uuid), verified_seller(uuid) to marketplace_app, marketplace_worker;
