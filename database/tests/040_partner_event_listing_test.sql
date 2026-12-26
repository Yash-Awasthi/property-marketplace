select expect('the last news of a listing is found without reading all of them', exists (
  select 1 from pg_indexes where indexname = 'partner_event_listing' and indexdef like '%listingId%listing.changed%'));
