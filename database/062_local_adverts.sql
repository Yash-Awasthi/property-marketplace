-- Adverts of local businesses such as painters and movers. They use the budgets, counts and refunds of the adverts for a
-- property. Nobody who offers property advertises here.

create table business (
  id                  uuid primary key default uuidv7(),
  account_id          uuid not null unique references account(id),
  name                text not null check (length(btrim(name)) between 2 and 120),
  category            text not null check (category in ('interiors', 'painter', 'movers', 'cleaning', 'pest_control', 'electrician',
    'plumber', 'carpenter', 'architect', 'building_materials', 'furniture', 'appliances', 'security', 'garden', 'solar', 'other')),
  about               text not null check (length(btrim(about)) between 10 and 2000),
  website             text check (website ~ '^https://' and length(website) <= 300),
  phone               text check (phone ~ '^\+91[1-9]\d{9}$'),
  latitude            double precision check (latitude between 6 and 38),
  longitude           double precision check (longitude between 68 and 98),
  state               text not null default 'checking' check (state in ('checking', 'approved', 'refused')),
  reason              text,
  decided_by          uuid references account(id),
  -- A website can change after it was approved, so somebody looks at it again.
  website_seen_at     timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint a_place_has_both check ((latitude is null) = (longitude is null)),
  constraint decided_by_somebody check (state = 'checking' or decided_by is not null)
);
create index business_waiting on business (updated_at, id) where state = 'checking';
create index business_decider on business (decided_by) where decided_by is not null;
comment on table business is 'private';
comment on column business.phone is 'Chosen by the advertiser to be public. It is no way to sign in.';

alter table business enable row level security;
create policy worker_all on business to marketplace_worker using (true) with check (true);
create policy system_all on business to marketplace_app using ((select acting_system())) with check ((select acting_system()));
create policy staff_all on business to marketplace_app using ((select is_staff())) with check ((select is_staff()));
create policy own_read on business for select to marketplace_app using (account_id = (select current_account()));
create policy own_insert on business for insert to marketplace_app
  with check (account_id = (select current_account()) and state = 'checking');
create policy own_update on business for update to marketplace_app
  using (account_id = (select current_account())) with check (account_id = (select current_account()) and state = 'checking');
grant select, insert, update on business to marketplace_app, marketplace_worker;
grant delete on business to marketplace_worker;

alter table campaign alter column offer_id drop not null;
alter table campaign add column business_id uuid references business(id);
alter table campaign add column headline text check (length(btrim(headline)) between 3 and 60);
alter table campaign add column body text check (length(btrim(body)) between 3 and 160);
alter table campaign add column picture text;
alter table campaign add column opens text check (opens in ('website', 'map', 'phone', 'page'));
alter table campaign add column click_paise bigint check (click_paise > 0);
-- Hexagons that the circles in `area` touch, to find the adverts of one place by index. The exact distance follows.
alter table campaign add column cells bigint[];
alter table campaign drop constraint if exists campaign_view_paise_check;
alter table campaign add constraint campaign_view_paise_check check (view_paise >= 0);
alter table campaign add constraint about_an_offer_or_a_business check (num_nonnulls(offer_id, business_id) = 1);
alter table campaign add constraint a_business_says_what_it_shows
  check (business_id is null or (num_nulls(headline, body, opens, cells, view_paise) = 0 and (view_paise > 0 or click_paise is not null)));
create index campaign_business on campaign (business_id) where business_id is not null;
create index campaign_cells on campaign using gin (cells) where business_id is not null and status = 'running';
alter table campaign_day add column clicks int not null default 0 check (clicks >= 0);

drop trigger decided_update on campaign;
create trigger decided_update before update on campaign for each row when (
  (new.account_id, new.offer_id, new.is_project, new.budget_paise, new.spent_paise, new.view_paise, new.business_id, new.click_paise)
    is distinct from (old.account_id, old.offer_id, old.is_project, old.budget_paise, old.spent_paise, old.view_paise, old.business_id, old.click_paise)
  or ((new.headline, new.body, new.picture, new.opens, new.cells) is distinct from (old.headline, old.body, old.picture, old.opens, old.cells)
    and old.status not in ('draft'))
  or (new.status is distinct from old.status and new.status <> 'ended'
    and not (old.status in ('running', 'paused') and new.status in ('running', 'paused'))))
  execute function decided_by('staff');
