-- How many accounts opened a property. Each account counts once, for good.
create table property_viewer (
  property_id uuid not null references property(id) on delete cascade,
  -- A coded mark of the account, a different one for every property, so that nobody can list what a person looked at.
  viewer      bytea not null,
  primary key (property_id, viewer)
);
comment on table property_viewer is 'private';
alter table property_viewer enable row level security;
create policy worker_all on property_viewer to marketplace_worker using (true) with check (true);
create policy system_all on property_viewer to marketplace_app using ((select acting_system())) with check ((select acting_system()));
grant select on property_viewer to marketplace_app, marketplace_worker;

alter table search_row add column views int not null default 0 check (views >= 0);
create index search_row_views on search_row (intent, views desc, property_id desc);

create function views_of(property uuid) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from property_viewer where property_id = property
$$;

create function count_viewers(ids uuid[], marks bytea[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  fresh uuid[];
begin
  -- Ordered, so that two servers writing at once do not block each other for good.
  with added as (
    insert into property_viewer (property_id, viewer)
    select p.id, seen.mark from unnest(ids, marks) as seen(id, mark) join property p on p.id = seen.id
    order by 1, 2 on conflict do nothing returning property_id
  )
  select array_agg(distinct property_id) into fresh from added;
  if fresh is null then return; end if;
  -- The build of a row takes the same lock, so neither saves a number that the other has just made old.
  perform pg_advisory_xact_lock(hashtextextended('search_row|' || id, 0)) from (select unnest(fresh)::text as id order by 1) one;
  update search_row set views = views_of(property_id) where property_id = any(fresh);
end $$;
revoke execute on function views_of(uuid), count_viewers(uuid[], bytea[]) from public;
grant execute on function views_of(uuid), count_viewers(uuid[], bytea[]) to marketplace_app, marketplace_worker;

-- A pick can stand as sponsored too, for somebody who pays outside the website. The suggested ones keep the order that an
-- administrator gives them.
alter table suggested_pick
  add column sponsored boolean not null default false,
  add column position  int not null default 0;
