-- One prepared row for each public property and intent, so that a search reads no other table.
-- The worker builds the rows (apps/server/src/search-row.ts). The triggers here only say what changed.
-- The table can be emptied and built again at any time.

-- The square of the map at the deepest zoom, 360 / 2^24 degrees wide. The two numbers are interleaved,
-- so a square of any coarser zoom is this number shifted right by two for each step.
create function map_square(longitude double precision, latitude double precision) returns bigint
language sql immutable strict parallel safe as $$
  select sum((((x >> bit) & 1) << (2 * bit)) | (((y >> bit) & 1) << (2 * bit + 1)))::bigint
  from (select floor((longitude + 180) / 360 * 16777216)::bigint as x, floor((latitude + 180) / 360 * 16777216)::bigint as y) at,
    generate_series(0, 23) as bit
$$;

create table search_row (
  property_id uuid not null references property(id) on delete cascade,
  intent      offer_intent not null,
  type        property_type not null,
  -- Its own locality first, then every place above it.
  places      uuid[] not null check (cardinality(places) > 0),
  -- The place the public may see: the pin, or the middle of the locality.
  latitude    double precision not null,
  longitude   double precision not null,
  exact_place boolean not null,
  spot        point not null generated always as (point(longitude, latitude)) stored,
  square      bigint not null generated always as (map_square(longitude, latitude)) stored,
  area_sqft   numeric(14, 2) not null,
  bedrooms    int,
  low         bigint not null,
  high        bigint not null,
  sellers     int not null check (sellers > 0),
  -- Every live offer: price, role, seller, confirmed, published. A filter that one offer must meet as a whole is checked here.
  offers      jsonb not null check (jsonb_typeof(offers) = 'array'),
  confirmed   timestamptz not null,
  published   timestamptz not null,
  frozen      boolean not null,
  -- The published order on the day the row was built, without the distance to a chosen place.
  order_value double precision not null,
  -- Of the address, the project, the places and the builders: each word, and after "~" its sound.
  words       text[] not null,
  built_at    timestamptz not null default now(),
  primary key (property_id, intent),
  check (low <= high)
);
create index search_row_best      on search_row (intent, order_value desc, property_id desc);
create index search_row_newest    on search_row (intent, published desc, property_id desc);
create index search_row_low       on search_row (intent, low, property_id desc);
create index search_row_high      on search_row (intent, high desc, property_id desc);
create index search_row_area      on search_row (intent, area_sqft, property_id desc);
create index search_row_type      on search_row (intent, type, bedrooms, low);
create index search_row_square    on search_row (intent, square);
create index search_row_spot      on search_row using gist (spot);
create index search_row_places    on search_row using gin (places);
create index search_row_words     on search_row using gin (words);
create index search_row_built     on search_row (built_at);

-- A plain list that only grows and is emptied by the worker, so that two changes never wait for each other.
create table search_change (
  id          bigint generated always as identity primary key,
  property_id uuid not null,
  changed_at  timestamptz not null default now()
);

create function mark_search(ids uuid[]) returns void
language sql security definer set search_path = public as $$
  insert into search_change (property_id) select distinct id from unnest(ids) as id where id is not null
$$;

create function offer_changes_search() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'live' and new.status <> 'live' then return null; end if;
    perform mark_search(array[old.property_id, new.property_id]);
  elsif tg_op = 'INSERT' and new.status = 'live' then
    perform mark_search(array[new.property_id]);
  elsif tg_op = 'DELETE' and old.status = 'live' then
    perform mark_search(array[old.property_id]);
  end if;
  return null;
end $$;
create trigger offer_search after insert or delete or update of
  status, price_paise, seller_id, seller_role, intent, property_id, availability_confirmed_at, published_at, public_place_agreed_at
  on offer for each row execute function offer_changes_search();

create function property_changes_search() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform mark_search(array[new.id]);
  return null;
end $$;
create trigger property_search after update of
  type, status, locality_id, typed_address, project_name, latitude, longitude, location_from, area_sqft, bedrooms, details
  on property for each row
  when ((old.type, old.status, old.locality_id, old.typed_address, old.project_name, old.latitude, old.longitude,
         old.location_from, old.area_sqft, old.bedrooms, old.details)
    is distinct from (new.type, new.status, new.locality_id, new.typed_address, new.project_name, new.latitude, new.longitude,
         new.location_from, new.area_sqft, new.bedrooms, new.details))
  execute function property_changes_search();

-- For tables with offer_id: photos, papers of the owner and visits of our staff count in the order.
create function offer_part_changes_search() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  part record;
begin
  if tg_op = 'DELETE' then part := old; else part := new; end if;
  perform mark_search(array(select property_id from offer where id = part.offer_id and status = 'live'));
  return null;
end $$;
create trigger media_search after insert or delete or update of state, kind, sha256, offer_id
  on media for each row execute function offer_part_changes_search();
create trigger authority_search after delete or update of result, revoked_at, expires_at
  on authority for each row execute function offer_part_changes_search();
create trigger live_video_check_search after delete or update of result, expires_at
  on live_video_check for each row execute function offer_part_changes_search();
create trigger site_visit_search after delete or update of result, expires_at
  on site_visit for each row execute function offer_part_changes_search();

create function verification_changes_search() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform mark_search(array(select property_id from offer where seller_id = new.account_id and status = 'live'));
  return null;
end $$;
create trigger verification_search after insert or update of result, revoked_at, expires_at
  on verification for each row execute function verification_changes_search();

create function account_changes_search() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform mark_search(array(select property_id from offer where seller_id = new.id and status = 'live'));
  return null;
end $$;
create trigger account_search after update of display_name on account for each row
  when (old.display_name is distinct from new.display_name) execute function account_changes_search();

-- A new name of a city changes many rows. The nightly run takes the places above.
create function locality_changes_search() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform mark_search(array(select id from property p where locality_id = new.id
    and exists (select 1 from offer o where o.property_id = p.id and o.status = 'live')));
  return null;
end $$;
create trigger locality_search after update of name_en, name_hi, aliases, parent_id, latitude, longitude
  on locality for each row execute function locality_changes_search();

-- Nothing in the rows is private, so they need no row rules.
grant select on search_row to marketplace_app;
grant select, insert, update, delete on search_row to marketplace_worker;
-- Update is what a lock on the taken rows needs.
grant select, update, delete on search_change to marketplace_worker;

revoke all on function mark_search(uuid[]), offer_changes_search(), property_changes_search(), offer_part_changes_search(),
  verification_changes_search(), account_changes_search(), locality_changes_search() from public;
grant execute on function map_square(double precision, double precision) to marketplace_app, marketplace_worker;
