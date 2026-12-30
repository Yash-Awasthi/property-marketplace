-- A price that rises has a first day, so sellers hear of it before. What was paid for a place is never lost on the way.

-- Set when a place was sponsored and is paid for longer without it: the days it had stay sponsored.
alter table fee_place add column sponsored_until timestamptz;
-- A refund takes off only the days it pays for, so what was refunded stands at the line and not at the place.
alter table fee_line
  add column id uuid not null default uuidv7() unique,
  -- The price of the order. A place that is paid for longer takes it over.
  add column price_id uuid references fee_price(id),
  -- Until when the place was sponsored before this line, so that a refund can go back to it.
  add column sponsored_before timestamptz,
  add column refunded_at timestamptz,
  -- For the one refund of each property that the terms allow after its listing was public.
  add column refunded_property uuid references property(id);
create index fee_line_price on fee_line (price_id) where price_id is not null;
create index fee_line_refunded on fee_line (refunded_property) where refunded_property is not null;
update fee_line l set refunded_at = t.ended_at, refunded_property = case when t.started_at is not null then t.refunded_property end
  from fee_place t where t.id = l.place_id and t.refunded_property is not null;
alter table fee_place drop column refunded_property;

drop function fee_price_of(uuid, offer_intent, bigint);
create function fee_price_of(property uuid, wanted offer_intent, paise bigint, at timestamptz default now()) returns setof fee_price language sql stable as $$
  with recursive up as (
    select l.id, l.parent_id from property p join locality l on l.id = p.locality_id where p.id = property
    union select l.id, l.parent_id from locality l join up on l.id = up.parent_id
  )
  select f.* from fee_price f, property p
  where p.id = property and f.active_from <= at and (f.active_to is null or f.active_to > at)
    and (f.city_id is null or f.city_id in (select id from up))
    and (f.type is null or f.type = p.type) and (f.intent is null or f.intent = wanted)
    and coalesce(paise, 0) >= f.from_paise and (f.to_paise is null or coalesce(paise, 0) < f.to_paise)
  order by f.city_id is null, f.type is null, f.intent is null, f.from_paise desc limit 1
$$;

create function fee_costs(property uuid, wanted offer_intent, paise bigint, at timestamptz) returns boolean language sql stable as $$
  select coalesce((select (f.tiers -> 0 ->> 'paise')::bigint > 0 from fee_price_of(property, wanted, paise, at) f), false)
$$;

create or replace function offer_moves_fee_days() returns trigger language plpgsql security definer set search_path = public as $$
declare
  frozen boolean := exists (select 1 from property where id = new.property_id and status = 'frozen');
begin
  if new.status = 'live' then
    update fee_place set days_waiting = 0, started_at = now(), paid_until = greatest(now(), fee_start()) + make_interval(days => days_waiting)
      where offer_id = new.id and ended_at is null and started_at is null and days_waiting > 0;
  end if;
  if (new.status = 'live' and frozen) or new.status = 'checking' or (old.status = 'live' and new.status = 'paused'
    and coalesce(new.closed_reason, '') not in ('not_confirmed', 'unpaid', 'full', 'account_restricted')) then
    update fee_place set stopped_at = now() where offer_id = new.id and ended_at is null and stopped_at is null and paid_until > now();
  -- Once the seller is done with a listing its place is free for another, so its days run again.
  elsif new.status in ('live', 'closed', 'expired', 'removed') then
    update fee_place set paid_until = paid_until + (now() - stopped_at), sponsored_until = sponsored_until + (now() - stopped_at), stopped_at = null
      where offer_id = new.id and ended_at is null and stopped_at is not null;
  end if;
  return null;
end $$;

create or replace function freeze_moves_fee_days() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'frozen' then
    update fee_place t set stopped_at = now() from offer o
      where o.id = t.offer_id and o.property_id = new.id and o.status = 'live' and t.ended_at is null and t.stopped_at is null and t.paid_until > now();
  elsif old.status = 'frozen' then
    update fee_place t set paid_until = t.paid_until + (now() - t.stopped_at), sponsored_until = t.sponsored_until + (now() - t.stopped_at), stopped_at = null
      from offer o where o.id = t.offer_id and o.property_id = new.id and o.status = 'live' and t.ended_at is null and t.stopped_at is not null;
  end if;
  return null;
end $$;

-- After a price began, a public listing has the same days of grace to pay it as after the start of the fee.
create or replace function fee_due(offer_id uuid, grace int) returns boolean language sql stable as $$
  select coalesce((
    select now() >= fee_start() + case when o.status = 'live' then make_interval(days => grace) else interval '0' end
      and not exists (select 1 from fee_place t where t.offer_id = o.id and t.ended_at is null
        and (t.days_waiting > 0 or coalesce(t.stopped_at, now()) < t.paid_until + make_interval(days => grace)))
      and fee_costs(o.property_id, o.intent, o.price_paise, now())
      and (o.status <> 'live' or fee_costs(o.property_id, o.intent, o.price_paise, now() - make_interval(days => grace)))
    from offer o where o.id = fee_due.offer_id), false)
$$;
