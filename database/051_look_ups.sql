-- Look-ups by a person or a payment that read the whole table, and two indexes that another one covers.
create index authority_granted_by            on authority (granted_by) where granted_by is not null;
create index property_correction_requested   on property_correction (requested_by);
create index locality_review_author          on locality_review (author_id);
create index passkey_challenge_account       on passkey_challenge (account_id);
create index payment_subscription            on payment (subscription_id) where subscription_id is not null;
create index payment_campaign                on payment (campaign_id) where campaign_id is not null;
create index referral_professional           on referral (professional_id);
drop index conversation_offer;
drop index property_identity_property;
