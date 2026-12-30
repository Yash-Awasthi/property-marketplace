-- An owner without a phone or an email signs a letter. A reviewer reads it together with the identity card and the ownership paper.

alter table authority drop constraint authority_kind_check;
alter table authority add constraint authority_kind_check check (
  kind in ('title', 'owner_consent', 'signed_consent', 'power_of_attorney', 'rera_project', 'lease'));
alter table authority drop constraint range_is_of_a_consent;
alter table authority add constraint range_is_of_a_consent check (
  kind in ('owner_consent', 'signed_consent') or num_nonnulls(price_low_paise, price_high_paise, asked_price_paise) = 0);
alter table authority add constraint signed_consent_is_a_paper check (
  kind <> 'signed_consent' or (document_id is not null and granted_by is null));
