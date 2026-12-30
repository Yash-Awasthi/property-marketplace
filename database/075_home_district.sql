-- The district a person wants to see prices for. Without one the pages show the first city of the service.
alter table account add column home_district_id uuid references locality(id) on delete set null;
comment on column account.home_district_id is 'A locality of the kind district, chosen in the settings.';
grant select (home_district_id) on account to marketplace_app;
