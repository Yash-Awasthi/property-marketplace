-- The yes of an owner covers one broker, a range of prices and six months. Only a broker may ask the buyer for brokerage.

alter table authority add column price_low_paise bigint;
alter table authority add column price_high_paise bigint;
alter table authority add column asked_price_paise bigint;
alter table authority add constraint range_is_of_a_consent check (
  kind = 'owner_consent' or num_nonnulls(price_low_paise, price_high_paise, asked_price_paise) = 0);
alter table authority add constraint range_is_whole check (
  num_nonnulls(price_low_paise, price_high_paise) in (0, 2) and price_low_paise > 0 and price_low_paise <= price_high_paise);
alter table authority add constraint asked_price_is_a_price check (asked_price_paise > 0);
comment on column authority.price_low_paise is 'The lowest price that the owner agreed to. Empty: from before owners were asked for a range.';
comment on column authority.asked_price_paise is 'A price outside the range, which waits for the owner. The offer keeps its old one.';

drop trigger decided_insert on authority;
create trigger decided_insert before insert on authority for each row when (
  new.result <> 'pending' or new.joint or (new.granted_by is not null and new.granted_by is distinct from current_account())
  or num_nonnulls(new.checked_at, new.checked_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by, new.sold_at,
                  new.price_low_paise, new.price_high_paise) > 0)
  execute function decided_by('staff');
drop trigger decided_update on authority;
create trigger decided_update before update on authority for each row when (
  (new.offer_id, new.kind, new.granted_by, new.checked_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by, new.revoke_reason, new.sold_at, new.joint,
   new.price_low_paise, new.price_high_paise)
    is distinct from (old.offer_id, old.kind, old.granted_by, old.checked_by, old.reviewed_document_id, old.expires_at, old.revoked_at, old.revoked_by, old.revoke_reason, old.sold_at, old.joint,
                      old.price_low_paise, old.price_high_paise)
  or (new.result is distinct from old.result and new.result <> 'expired'))
  execute function decided_by('staff');

-- What owners agreed to before this: a tenth around the price of that day, and six months from now.
update authority a set price_low_paise = greatest(1, o.price_paise * 9 / 10), price_high_paise = o.price_paise * 11 / 10,
  expires_at = coalesce(a.expires_at, now() + interval '183 days')
from offer o where o.id = a.offer_id and a.kind = 'owner_consent' and a.granted_by is not null and a.revoked_at is null
  and a.result in ('pending', 'passed') and o.price_paise is not null;

update offer set brokerage_paise = 0 where seller_role <> 'broker' and brokerage_paise is distinct from 0;
alter table offer add constraint only_a_broker_asks_brokerage check (seller_role = 'broker' or coalesce(brokerage_paise, 0) = 0);
