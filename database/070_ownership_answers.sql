-- What a seller says about the ownership of a property for sale, and when. Buyers see it as the words of the seller.
alter table offer add column ownership jsonb;
alter table offer add column ownership_at timestamptz;
alter table offer add constraint ownership_is_complete check (ownership is null or (
  ownership_at is not null and ownership ?& array['allAgree', 'ownerDied', 'loan', 'courtCase']
  and ownership - array['allAgree', 'ownerDied', 'loan', 'courtCase'] = '{}'
  and coalesce(ownership ->> 'allAgree', '') in ('yes', 'no', 'unknown')
  and coalesce(ownership ->> 'ownerDied', '') in ('yes', 'no', 'unknown')
  and coalesce(ownership ->> 'loan', '') in ('yes', 'no', 'unknown')
  and coalesce(ownership ->> 'courtCase', '') in ('yes', 'no', 'unknown')));

alter table offer_check drop constraint offer_check_kind_check;
alter table offer_check add constraint offer_check_kind_check check (kind in (
  'identity', 'role', 'authority', 'location', 'duplicate', 'media', 'words', 'tribal_land', 'ownership', 'rera', 'live_video',
  'site_visit', 'capture', 'dispute', 'approval'));

-- A state can withdraw a registration before its last day, so a person looks at it again.
alter table verification add column looked_again_at timestamptz;
create index verification_registrations on verification (checked_at)
  where kind in ('rera_agent', 'rera_project') and result = 'passed' and revoked_at is null;
