-- Finds the few offers that changed lately, for notices about saved properties.
create index offer_updated on offer (updated_at);
