-- What a partner was last told about a listing is asked for every changed listing, every 15 seconds.
create index partner_event_listing on partner_event (address_id, (data ->> 'listingId'), created_at desc, id desc)
  where kind = 'listing.changed';
