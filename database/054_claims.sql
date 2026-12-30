-- An owner can prove that a property is theirs without listing it. The claim is their draft offer, which stays a draft.

alter table offer add column claim boolean not null default false;
alter table offer add constraint claim_is_of_an_owner check (
  not claim or (seller_role = 'owner' and intent = 'sale' and status not in ('checking', 'live', 'paused')));
create index offer_claim on offer (property_id) where claim;
comment on column offer.claim is 'The owner proves the property without offering it. It gives the rights of an owner, and nobody else sees it.';
