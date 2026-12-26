-- A removal order blocks the property until it is lifted. A reviewer names the new order, an administrator approves.
alter table legal_order
  add column lift_reference text check (length(lift_reference) between 1 and 200),
  add column lifted_at timestamptz,
  add column lifted_by uuid references account(id),
  add check ((lifted_at is null) = (lifted_by is null)),
  add check (lifted_at is null or (action = 'removed' and lift_reference is not null));
create index legal_order_removed on legal_order (subject_id) where action = 'removed' and lifted_at is null;

-- A power of attorney ends some day. Those that passed without a date are looked at again within 30 days.
with dated as (
  update authority set expires_at = now() + interval '30 days'
  where kind = 'power_of_attorney' and result = 'passed' and revoked_at is null and expires_at is null
  returning offer_id)
update offer_check set expires_at = now() + interval '30 days'
  where kind = 'authority' and result = 'passed' and offer_id in (select offer_id from dated);

-- The program asks for one while a seller saves, who may not see it.
create policy program_reads on legal_order for select to marketplace_app using ((select acting_system()));
