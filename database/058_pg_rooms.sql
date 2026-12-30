-- Paying guest houses and co-living. One offer is one house, and its price is that of the cheapest free bed.

create table pg_room (
  offer_id      uuid not null references offer(id),
  sharing       smallint not null check (sharing between 1 and 12),
  price_paise   bigint not null check (price_paise >= 100),
  deposit_paise bigint not null check (deposit_paise >= 0),
  free_beds     smallint not null check (free_beds between 0 and 500),
  updated_at    timestamptz not null default now(),
  primary key (offer_id, sharing)
);
comment on table pg_room is 'private';
comment on column pg_room.sharing is 'People in one room';
comment on column pg_room.price_paise is 'For one bed and one month';

grant select, insert, update, delete on pg_room to marketplace_app;
grant select, insert, update, delete on pg_room to marketplace_worker;

do $$
declare
  me constant text := '(select current_account())';
  office constant text := '(select my_office())';
  my_offer constant text := format(
    '(organisation_id is null and seller_id = %1$s) or (organisation_id = %2$s and seller_id = %1$s) or organisation_id = (select office_for(''list''))', me, office);
  my_offers constant text := format('offer_id in (select id from offer where %s)', my_offer);
begin
  alter table pg_room enable row level security;
  create policy worker_all on pg_room to marketplace_worker using (true) with check (true);
  create policy system_all on pg_room to marketplace_app using ((select acting_system())) with check ((select acting_system()));
  create policy staff_read on pg_room for select to marketplace_app using ((select is_staff()));
  execute format('create policy own_read on pg_room for select to marketplace_app using (offer_id in (select id from offer where status not in (''draft'', ''checking'') or %s))', my_offer);
  execute format('create policy own_insert on pg_room for insert to marketplace_app with check (%s)', my_offers);
  execute format('create policy own_update on pg_room for update to marketplace_app using (%s) with check (%s)', my_offers, my_offers);
  execute format('create policy own_delete on pg_room for delete to marketplace_app using (%s)', my_offers);
end $$;

-- An operator who is not the owner shows a lease that allows it.
alter table authority drop constraint authority_kind_check;
alter table authority add constraint authority_kind_check check (kind in ('title', 'owner_consent', 'power_of_attorney', 'rera_project', 'lease'));
alter table authority add constraint lease_that_passed_ends check (kind <> 'lease' or result <> 'passed' or expires_at is not null);

create or replace function property_marks(bedrooms int, details jsonb) returns text[]
language sql immutable parallel safe as $$
  select array_remove(array[
      'bed:' || case when bedrooms >= 5 then 5 else bedrooms end,
      'furnishing:' || (details ->> 'furnishing'),
      'facing:' || (details ->> 'facing'),
      'floor:' || case
        when (details ->> 'floor')::int <= 0 then 'ground'
        when (details ->> 'floor')::int <= 3 then 'low'
        when (details ->> 'floor')::int <= 9 then 'middle'
        else (case when details ->> 'floor' is not null then 'high' end) end,
      case when (details ->> 'parking')::int > 0 then 'parking' end,
      'for:' || (details ->> 'forWhom'),
      case when details ->> 'meals' <> 'none' then 'meals' end
    ], null)
    -- At least so many.
    || array(select 'bath:' || n from generate_series(1, 4) as n where n <= (details ->> 'bathrooms')::int)
$$;

-- The kinds of room with a free bed. As for property_marks, the live search and the prepared rows both call it.
create function room_marks(property uuid) returns text[]
language sql stable parallel safe as $$
  select array(select distinct 'share:' || least(r.sharing, 3) from pg_room r join offer o on o.id = r.offer_id
    where o.property_id = property and o.status = 'live' and r.free_beds > 0)
$$;
grant execute on function room_marks(uuid) to marketplace_app, marketplace_worker;
