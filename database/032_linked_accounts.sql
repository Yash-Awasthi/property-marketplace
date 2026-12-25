-- Two accounts that look like one person, for a reviewer to look at.

alter table fraud_signal drop constraint fraud_signal_kind_check;
alter table fraud_signal add constraint fraud_signal_kind_check
  check (kind in ('odd_price', 'same_message', 'same_number', 'same_paper', 'linked_accounts'));
alter table fraud_signal add constraint linked_accounts_have_a_score check (kind <> 'linked_accounts' or score is not null);

-- The same long text on two offers. Short ones are alike by chance.
create index offer_text on offer (md5(description)) where length(description) >= 80;
create index verification_supplier on verification (supplier_reference) where supplier_reference is not null;
