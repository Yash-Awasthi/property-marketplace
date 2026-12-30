-- Colonies, societies and sectors have no official list, so they are learned from what sellers type.

alter table locality add column learned boolean not null default false;
alter table locality add column merged_into uuid references locality(id);
alter table locality add column not_names text[] not null default '{}';
alter table locality add constraint not_merged_into_itself check (merged_into is distinct from id);
alter table locality add constraint learned_is_an_area check (not learned or (kind = 'locality' and parent_id is not null));
create index locality_merged on locality (merged_into) where merged_into is not null;
comment on column locality.learned is 'Made from the names that sellers typed. Its middle and size follow the pins of its listings.';
comment on column locality.merged_into is 'Staff joined it to this one. Old links and saved searches still find it.';
comment on column locality.not_names is 'Sounds that staff separated from this area, so that they are not joined again.';

alter table property add column area_name text check (length(area_name) between 2 and 80);
alter table property add column area_id uuid references locality(id);
create index property_area on property (area_id) where area_id is not null;
create index property_area_name on property (locality_id) where area_name is not null;
comment on column property.area_name is 'Colony, society or sector as the seller typed it.';
comment on column property.area_id is 'The area that this name stands for. locality_id stays the place whose code is in the keys of the property.';

drop trigger property_search on property;
create trigger property_search after update of
  type, status, locality_id, area_id, area_name, typed_address, project_name, latitude, longitude, location_from, area_sqft, bedrooms, details
  on property for each row
  when ((old.type, old.status, old.locality_id, old.area_id, old.area_name, old.typed_address, old.project_name, old.latitude,
         old.longitude, old.location_from, old.area_sqft, old.bedrooms, old.details)
    is distinct from (new.type, new.status, new.locality_id, new.area_id, new.area_name, new.typed_address, new.project_name,
         new.latitude, new.longitude, new.location_from, new.area_sqft, new.bedrooms, new.details))
  execute function property_changes_search();

-- People who search in a city also mean these places, which lie outside it.
create table city_around (
  city_id  uuid not null references locality(id) on delete cascade,
  place_id uuid not null references locality(id) on delete cascade,
  primary key (city_id, place_id),
  check (city_id <> place_id)
);
create index city_around_place on city_around (place_id);
comment on table city_around is 'public';
create trigger decided_change before insert or update or delete on city_around
  for each statement execute function decided_by('staff');
grant select, insert, delete on city_around to marketplace_app;
grant select on city_around to marketplace_worker;

-- What a search in words did not understand, or did not find. No person, no address, no long number.
create table search_miss (
  id      bigint generated always as identity primary key,
  day     date not null default (now() at time zone 'Asia/Kolkata')::date,
  said    text not null check (length(said) between 1 and 200),
  rest    text,
  city_id uuid references locality(id) on delete set null,
  times   int not null default 1,
  unique (day, said)
);
create index search_miss_city on search_miss (city_id) where city_id is not null;
comment on table search_miss is 'staff';
alter table search_miss enable row level security;
create policy program_all on search_miss to marketplace_app using ((select acting_system())) with check ((select acting_system()));
create policy staff_reads on search_miss for select to marketplace_app using ((select is_staff()));
create policy worker_all on search_miss to marketplace_worker using (true) with check (true);
grant select, insert, update on search_miss to marketplace_app;
grant select, delete on search_miss to marketplace_worker;

alter table fraud_signal drop constraint fraud_signal_kind_check;
alter table fraud_signal add constraint fraud_signal_kind_check
  check (kind in ('odd_price', 'same_message', 'same_number', 'same_paper', 'linked_accounts', 'false_sales', 'far_area'));

-- The words of these rows were made before गांव met "gaon" and the dotted letters met "d".
select mark_search(array(select id from property where typed_address ~ '[डढ]\u093c|ग\u093e[\u0901\u0902]?व|g[ao]'));
