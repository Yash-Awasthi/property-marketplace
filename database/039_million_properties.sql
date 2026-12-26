-- What a million properties showed (docs/18-speed.md).

-- The task that follows the opening of a state runs every minute.
create index property_state on property (state_code);
create index offer_state_closed on offer (id) where status = 'paused' and closed_reason = 'state_closed';

-- A plot has no bedrooms. Without this the database expects many and reads a whole order to find none.
create statistics search_row_kinds (mcv) on type, bedrooms from search_row;
analyze search_row;
