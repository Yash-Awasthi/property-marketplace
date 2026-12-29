-- A sale ends what the old owner proved, silence closes nothing, and people who own together are no dispute.

alter table authority add column sold_at timestamptz;
alter table authority add column says_joint boolean not null default false;
alter table authority add column joint boolean not null default false;
comment on column authority.sold_at is 'The property was sold then, so this paper counts no more. A reviewer looks at it again if the sale fell through.';
comment on column authority.says_joint is 'The seller says that they own it together with somebody.';
comment on column authority.joint is 'A reviewer saw this name beside that of another owner on the paper.';
alter table authority add constraint joint_is_a_title check (kind = 'title' or not (joint or says_joint));

-- Every owner is asked once about one sale. While an owner says that it is sold, nobody new makes contact.
alter table sale_report add column by_owner boolean not null default false;
alter table sale_report drop constraint sale_report_answer_check;
alter table sale_report add constraint sale_report_answer_check check (answer in ('yes', 'no', 'none'));
comment on column sale_report.answer is 'none: the owner did not answer in time';
create unique index sale_report_open_owner on sale_report (offer_id, owner_id) where answer is null;
drop index sale_report_open;
create index sale_report_offer on sale_report (offer_id);
create index sale_report_denied on sale_report (reported_by) where answer = 'no';

alter table fraud_signal drop constraint fraud_signal_kind_check;
alter table fraud_signal add constraint fraud_signal_kind_check
  check (kind in ('odd_price', 'same_message', 'same_number', 'same_paper', 'linked_accounts', 'false_sales'));

drop trigger decided_insert on authority;
create trigger decided_insert before insert on authority for each row when (
  new.result <> 'pending' or new.joint or (new.granted_by is not null and new.granted_by is distinct from current_account())
  or num_nonnulls(new.checked_at, new.checked_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by, new.sold_at) > 0)
  execute function decided_by('staff');
drop trigger decided_update on authority;
create trigger decided_update before update on authority for each row when (
  (new.offer_id, new.kind, new.granted_by, new.checked_by, new.reviewed_document_id, new.expires_at, new.revoked_at, new.revoked_by, new.revoke_reason, new.sold_at, new.joint)
    is distinct from (old.offer_id, old.kind, old.granted_by, old.checked_by, old.reviewed_document_id, old.expires_at, old.revoked_at, old.revoked_by, old.revoke_reason, old.sold_at, old.joint)
  or (new.result is distinct from old.result and new.result <> 'expired'))
  execute function decided_by('staff');

-- Sales from before this rule: what was proved until an owner closed the offer as sold.
update authority a set result = 'expired', note = 'property_sold', sold_at = s.sold
from offer o, (
  select property_id, max(updated_at) as sold from offer
  where status = 'closed' and closed_reason = 'sold' and seller_role = 'owner' group by property_id) s
where o.id = a.offer_id and s.property_id = o.property_id and a.result = 'passed' and a.revoked_at is null
  and a.kind in ('title', 'owner_consent', 'power_of_attorney') and coalesce(a.checked_at, a.created_at) <= s.sold
  and o.status not in ('checking', 'live', 'paused');
