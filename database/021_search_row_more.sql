-- Indexes for the searches by price and seller, which one offer must meet as a whole.

-- Only rows with two or more sellers can match with some of their offers and not with others.
create index search_row_shared_best on search_row (intent, order_value desc) where sellers > 1;
create index search_row_shared_low  on search_row (intent, low, high) where sellers > 1;
create index search_row_shared_high on search_row (intent, high, low) where sellers > 1;
-- A seller role that few rows have.
create index search_row_offers      on search_row using gin (offers jsonb_path_ops);
