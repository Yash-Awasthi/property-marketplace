-- Look-ups that read a whole table once there are many rows. Found with load/run.ts on a filled database.

-- The other indexes by property hold only open offers, and a property's history needs the closed ones too.
create index offer_property              on offer (property_id);

-- What one person has: their own pages, the copy of their data and the end of an account.
create index complaint_raised_by         on complaint (raised_by);
create index complaint_appeal_raised_by  on complaint_appeal (raised_by);
create index document_account            on document (account_id);
create index data_request_account        on data_request (account_id);
create index saved_search_account        on saved_search (account_id);
create index review_author               on review (author_id);
create index payment_account             on payment (account_id);
create index subscription_account        on subscription (account_id);
create index referral_account            on referral (account_id);
create index campaign_account            on campaign (account_id);
create index account_block_blocked       on account_block (blocked_id);
create index property_submission_account on property_submission (account_id);

-- What belongs to one property or offer: merging, checks and removal.
create index property_submission_offer   on property_submission (offer_id);
create index property_correction_of      on property_correction (property_id);
create index match_decision_property     on match_decision (property_id);
create index match_decision_candidate    on match_decision (candidate_id);
create index property_merge_into         on property_merge (into_property);
create index property_merge_from         on property_merge (from_property);
create index property_merged_into        on property (merged_into) where merged_into is not null;
create index saved_property_of           on saved_property (property_id);
create index comparison_item_of          on comparison_item (property_id);
create index fraud_signal_account        on fraud_signal (account_id);
create index fraud_signal_offer          on fraud_signal (offer_id);
create index campaign_offer              on campaign (offer_id);

-- Photos that staff took on a visit.
create index media_added_by              on media (added_by) where added_by is not null;

-- Figures that are asked every minute.
create index media_checking              on media (created_at) where state = 'checking';
create index notification_created        on notification (created_at);

-- All that a map of a wide area needs, so that the rows themselves are not read.
create index search_row_map on search_row (intent, square)
  include (latitude, longitude, exact_place, low, high, sellers, type, bedrooms, area_sqft, property_id);
drop index search_row_square;

-- For filters that only some offers of a property meet: the best a row can be when only those count.
alter table search_row
  add column latest     timestamptz,
  add column order_most double precision;
update search_row set order_most = order_value + 100,
  latest = (select max((e ->> 'published')::timestamptz) from jsonb_array_elements(offers) e);
alter table search_row alter column latest set not null, alter column order_most set not null;
comment on column search_row.latest is 'When its newest offer was published';
comment on column search_row.order_most is 'Its order value if only the newest offer counted';
drop index search_row_shared_best;
create index search_row_shared_most   on search_row (intent, order_most desc) where sellers > 1;
create index search_row_shared_latest on search_row (intent, latest desc) where sellers > 1;
