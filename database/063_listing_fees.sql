-- A listing that is public takes one paid place of its seller, once the fee is switched on. Places are bought for days,
-- pass from one listing to another, and renew on one day for each seller.

alter table product_setting add column starts_at timestamptz;
insert into product_setting (name) values ('listing_fee');

-- What a place costs a month by its number in the seller's count. The most exact row holds: city, then type, intent and
-- price. Without a row, or with a price of zero, listing is free.
create table fee_price (
  id              uuid primary key default uuidv7(),
  city_id         uuid references locality(id),
  type            property_type,
  intent          offer_intent,
  from_paise      bigint not null default 0 check (from_paise >= 0),
  to_paise        bigint check (to_paise > from_paise),
  -- [{"from": 1, "paise": 19900}, {"from": 2, "paise": 12500}]
  tiers           jsonb not null check (jsonb_typeof(tiers) = 'array' and jsonb_array_length(tiers) between 1 and 10),
  sponsored_paise bigint not null check (sponsored_paise >= 0),
  added_by        uuid not null references account(id),
  active_from     timestamptz not null default now(),
  active_to       timestamptz check (active_to >= active_from)
);
create unique index one_fee_price_for_a_case on fee_price (city_id, type, intent, from_paise) nulls not distinct where active_to is null;
create index fee_price_added_by on fee_price (added_by);
comment on table fee_price is 'public';

create table fee_place (
  id                uuid primary key default uuidv7(),
  account_id        uuid not null references account(id),
  organisation_id   uuid references organisation(id),
  price_id          uuid not null references fee_price(id),
  offer_id          uuid references offer(id),
  sponsored         boolean not null default false,
  -- Paid days that begin when the listing goes live.
  days_waiting      int not null default 0 check (days_waiting >= 0),
  started_at        timestamptz,
  paid_until        timestamptz,
  -- Set while the listing is hidden through no act of its seller. These days are added when it comes back.
  stopped_at        timestamptz,
  -- Changes to another listing in this period, apart from those after a sale.
  moves             int not null default 0,
  ended_at          timestamptz,
  refunded_property uuid references property(id),
  called_at         timestamptz,
  created_at        timestamptz not null default now(),
  check ((started_at is null) = (paid_until is null))
);
create unique index one_place_for_an_offer on fee_place (offer_id) where ended_at is null and offer_id is not null;
create index fee_place_offer on fee_place (offer_id);
create index fee_place_account on fee_place (account_id);
create index fee_place_office on fee_place (organisation_id) where organisation_id is not null;
create index fee_place_price on fee_place (price_id);
create index fee_place_ends on fee_place (paid_until) where ended_at is null;
create index fee_place_sponsored on fee_place (offer_id) where sponsored and ended_at is null;
create index fee_place_refunded on fee_place (refunded_property) where refunded_property is not null;
comment on table fee_place is 'private';

create table fee_order (
  id           uuid primary key default uuidv7(),
  account_id   uuid not null references account(id),
  tax_percent  numeric(5, 2) not null check (tax_percent >= 0),
  total_paise  bigint not null check (total_paise > 0),
  created_at   timestamptz not null default now(),
  cancelled_at timestamptz,
  begun_at     timestamptz
);
create index fee_order_account on fee_order (account_id);
comment on table fee_order is 'private';

create table fee_line (
  order_id    uuid not null references fee_order(id),
  place_id    uuid not null references fee_place(id),
  days        int not null check (days > 0),
  sponsored   boolean not null,
  -- Only the extra price, for a place that is paid already.
  only_extra  boolean not null default false,
  total_paise bigint not null check (total_paise >= 0),
  primary key (order_id, place_id)
);
create index fee_line_place on fee_line (place_id);
comment on table fee_line is 'private';

alter table payment add column fee_order_id uuid references fee_order(id);
create index payment_fee_order on payment (fee_order_id) where fee_order_id is not null;
do $$
declare
  old text;
begin
  select conname into strict old from pg_constraint
    where conrelid = 'payment'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%num_nonnulls(subscription_id, campaign_id)%';
  execute format('alter table payment drop constraint %I', old);
end $$;
alter table payment add constraint payment_is_for_one_thing check (num_nonnulls(subscription_id, campaign_id, fee_order_id) = 1);

-- Listings that an administrator puts forward. Never for money.
create table suggested_pick (
  id        uuid primary key default uuidv7(),
  offer_id  uuid not null references offer(id),
  reason    text not null check (length(btrim(reason)) between 5 and 500),
  picked_by uuid not null references account(id),
  picked_at timestamptz not null default now(),
  ends_at   timestamptz not null check (ends_at > picked_at)
);
create index suggested_pick_offer on suggested_pick (offer_id);
create index suggested_pick_by on suggested_pick (picked_by);
create index suggested_pick_ends on suggested_pick (ends_at);
comment on table suggested_pick is 'staff';

-- The start of the fee, or null while it is off.
create function fee_start() returns timestamptz language sql stable as $$
  select starts_at from product_setting where name = 'listing_fee' and enabled
$$;

create function fee_price_of(property uuid, wanted offer_intent, paise bigint) returns setof fee_price language sql stable as $$
  with recursive up as (
    select l.id, l.parent_id from property p join locality l on l.id = p.locality_id where p.id = property
    union select l.id, l.parent_id from locality l join up on l.id = up.parent_id
  )
  select f.* from fee_price f, property p
  where p.id = property and f.active_to is null
    and (f.city_id is null or f.city_id in (select id from up))
    and (f.type is null or f.type = p.type) and (f.intent is null or f.intent = wanted)
    and coalesce(paise, 0) >= f.from_paise and (f.to_paise is null or coalesce(paise, 0) < f.to_paise)
  order by f.city_id is null, f.type is null, f.intent is null, f.from_paise desc limit 1
$$;

-- Whether a public place of this offer has to be paid and is not. `grace` in days also covers an offer that was public
-- when the fee began.
create function fee_due(offer_id uuid, grace int) returns boolean language sql stable as $$
  select coalesce((
    select now() >= fee_start() + case when o.status = 'live' then make_interval(days => grace) else interval '0' end
      and coalesce((select (f.tiers -> 0 ->> 'paise')::bigint > 0 from fee_price_of(o.property_id, o.intent, o.price_paise) f), false)
      and not exists (select 1 from fee_place t where t.offer_id = o.id and t.ended_at is null
        and (t.days_waiting > 0 or coalesce(t.stopped_at, now()) < t.paid_until + make_interval(days => grace)))
    from offer o where o.id = fee_due.offer_id), false)
$$;

-- The days of a place run while its listing is public, and also while its own seller hides it.
create function offer_moves_fee_days() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'live' then
    update fee_place set days_waiting = 0, started_at = now(), paid_until = greatest(now(), fee_start()) + make_interval(days => days_waiting)
      where offer_id = new.id and ended_at is null and started_at is null and days_waiting > 0;
    update fee_place set paid_until = paid_until + (now() - stopped_at), stopped_at = null
      where offer_id = new.id and ended_at is null and stopped_at is not null;
  elsif old.status = 'live' and new.status in ('checking', 'paused')
    and coalesce(new.closed_reason, '') not in ('not_confirmed', 'unpaid', 'full', 'account_restricted') then
    update fee_place set stopped_at = now() where offer_id = new.id and ended_at is null and paid_until > now();
  end if;
  return null;
end $$;
create trigger offer_fee_days after update of status on offer for each row when (new.status is distinct from old.status)
  execute function offer_moves_fee_days();

-- Nobody new can write to the sellers of a frozen property, so these days are given back too.
create function freeze_moves_fee_days() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'frozen' then
    update fee_place t set stopped_at = now() from offer o
      where o.id = t.offer_id and o.property_id = new.id and o.status = 'live' and t.ended_at is null and t.stopped_at is null and t.paid_until > now();
  elsif old.status = 'frozen' then
    update fee_place t set paid_until = t.paid_until + (now() - t.stopped_at), stopped_at = null from offer o
      where o.id = t.offer_id and o.property_id = new.id and o.status = 'live' and t.ended_at is null and t.stopped_at is not null;
  end if;
  return null;
end $$;
create trigger property_fee_days after update of status on property for each row when (new.status is distinct from old.status)
  execute function freeze_moves_fee_days();

revoke execute on function offer_moves_fee_days(), freeze_moves_fee_days() from public;

do $$
declare
  t text;
begin
  foreach t in array array['fee_place', 'fee_order', 'fee_line', 'suggested_pick'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t);
    execute format('create policy staff_all on %I to marketplace_app using ((select is_staff())) with check ((select is_staff()))', t);
    execute format('grant select, insert, update on %I to marketplace_app, marketplace_worker', t);
    execute format('grant delete on %I to marketplace_worker', t);
  end loop;
end $$;
grant select, insert, update on fee_price to marketplace_app, marketplace_worker;
create policy own_read on fee_place for select to marketplace_app using (account_id = (select current_account()));
create policy own_read on fee_order for select to marketplace_app using (account_id = (select current_account()));
create policy own_read on fee_line for select to marketplace_app
  using (exists (select 1 from fee_order f where f.id = fee_line.order_id and f.account_id = (select current_account())));
