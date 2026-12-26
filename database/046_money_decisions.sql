-- A person may change their own rows, but not the answer in them: whether a payment arrived, how long a plan
-- runs, whether a check passed. The row rules know only rows, so triggers keep these columns.

-- 'staff' lets staff decide too. Otherwise only the program does, for everybody alike.
create function decided_by() returns trigger language plpgsql as $$
begin
  if not acting_system() and pg_has_role(current_user, 'marketplace_app', 'usage')
    and not (select rolsuper from pg_roles where rolname = current_user)
    and not (tg_argv[0] = 'staff' and is_staff()) then
    raise exception 'a person does not decide this in %', tg_table_name using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger decided_insert before insert on payment for each row when (
  new.status <> 'pending' or num_nonnulls(new.paid_at, new.invoice_number, new.provider_reference, new.second_of) > 0)
  execute function decided_by('program');
create trigger decided_update before update on payment for each row when (
  (new.account_id, new.amount_paise, new.paid_at, new.invoice_number, new.failed_reason, new.second_of, new.subscription_id, new.campaign_id)
    is distinct from (old.account_id, old.amount_paise, old.paid_at, old.invoice_number, old.failed_reason, old.second_of, old.subscription_id, old.campaign_id)
  -- The page of the company opened again: it waits once more.
  or (new.status is distinct from old.status and (new.status <> 'pending' or old.status = 'paid'))
  or (new.provider_reference is distinct from old.provider_reference and new.provider_reference is not null))
  execute function decided_by('program');

create trigger decided_update before update on subscription for each row when (
  (new.account_id, new.plan_id, new.terms_copy, new.starts_at, new.ends_at)
    is distinct from (old.account_id, old.plan_id, old.terms_copy, old.starts_at, old.ends_at)
  or (old.cancelled_at is not null and new.cancelled_at is distinct from old.cancelled_at))
  execute function decided_by('program');

create trigger decided_insert before insert on verification for each row when (
  new.result <> 'pending' or new.sampled
  or num_nonnulls(new.checked_by, new.second_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by) > 0)
  execute function decided_by('staff');
-- A person who sends another paper ends the case of the first one.
create trigger decided_update before update on verification for each row when (
  (new.account_id, new.organisation_id, new.kind, new.provider, new.reference, new.level, new.supplier_reference, new.sampled,
    new.checked_by, new.second_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by, new.revoke_reason)
    is distinct from (old.account_id, old.organisation_id, old.kind, old.provider, old.reference, old.level, old.supplier_reference, old.sampled,
    old.checked_by, old.second_by, old.reviewed_document_id, old.expires_at, old.revoked_at, old.revoked_by, old.revoke_reason)
  or (new.result is distinct from old.result and new.result <> 'expired'))
  execute function decided_by('staff');
