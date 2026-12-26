-- Work that keeps failing is tried three times and then left to a person.
alter table listing_import_row add column tries smallint not null default 0;
-- The offers that failed under this version, each with its number of tries.
alter table state_rule_set add column failed_offers jsonb not null default '{}';
