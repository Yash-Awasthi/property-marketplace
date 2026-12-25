-- More filters. The facts a person can choose by stand in the prepared rows, so that each has an index.

-- Facts as short marks. The live search and the builder of the rows both call it, so they cannot differ.
create function property_marks(bedrooms int, details jsonb) returns text[]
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
      case when (details ->> 'parking')::int > 0 then 'parking' end
    ], null)
    -- At least so many.
    || array(select 'bath:' || n from generate_series(1, 4) as n where n <= (details ->> 'bathrooms')::int)
$$;
grant execute on function property_marks(int, jsonb) to marketplace_app, marketplace_worker;

alter table search_row
  add column marks         text[] not null default '{}',
  add column built_year    int,
  add column ready_by      date,
  -- The order value if only the offers of this kind of seller counted. Empty without such an offer.
  add column order_owner          double precision,
  add column order_representative double precision,
  add column order_broker         double precision,
  add column order_builder        double precision;
comment on column search_row.marks is 'Of property_marks, and: seen (our staff saw it), free (an offer without brokerage), all_free';

create index search_row_marks  on search_row using gin (marks);
create index search_row_year   on search_row (intent, built_year) where built_year is not null;
create index search_row_ready  on search_row (intent, ready_by) where ready_by is not null;
create index search_row_latest on search_row (intent, latest);
create index search_row_owner          on search_row (intent, order_owner desc, property_id desc) where order_owner is not null;
create index search_row_representative on search_row (intent, order_representative desc, property_id desc) where order_representative is not null;
create index search_row_broker         on search_row (intent, order_broker desc, property_id desc) where order_broker is not null;
create index search_row_builder        on search_row (intent, order_builder desc, property_id desc) where order_builder is not null;

-- The brokerage is something to choose by now.
drop trigger offer_search on offer;
create trigger offer_search after insert or delete or update of
  status, price_paise, brokerage_paise, seller_id, seller_role, intent, property_id, availability_confirmed_at, published_at, public_place_agreed_at
  on offer for each row execute function offer_changes_search();

-- Until every row is built again the search reads the offers themselves.
update system_run set details = '{}' where name = 'search-compare';
