-- Plans for an account are gone: a place is paid for each listing (063). A bill that was paid must stay readable,
-- so a database that has one keeps its plans, and this file stops.

do $$ begin
  if exists (select 1 from payment where subscription_id is not null and status = 'paid') then
    raise exception 'Bills of account plans were paid here. Keep them, and leave 069 out until the tax years are over';
  end if;
end $$;
delete from payment where subscription_id is not null;
drop trigger decided_update on payment;
create trigger decided_update before update on payment for each row when (
  (new.account_id, new.amount_paise, new.paid_at, new.invoice_number, new.failed_reason, new.second_of, new.fee_order_id, new.campaign_id)
    is distinct from (old.account_id, old.amount_paise, old.paid_at, old.invoice_number, old.failed_reason, old.second_of, old.fee_order_id, old.campaign_id)
  -- The page of the company opened again: it waits once more.
  or (new.status is distinct from old.status and (new.status <> 'pending' or old.status = 'paid'))
  or (new.provider_reference is distinct from old.provider_reference and new.provider_reference is not null))
  execute function decided_by('program');
alter table payment drop constraint payment_is_for_one_thing;
alter table payment drop column subscription_id;
alter table payment add constraint payment_is_for_one_thing check (num_nonnulls(campaign_id, fee_order_id) = 1);
drop table subscription;
drop table plan;
delete from product_setting where name = 'platform_fee';
