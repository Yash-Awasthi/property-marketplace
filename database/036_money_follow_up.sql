-- Every try of a refund has a reference of its own at the company. A late "failed" for an earlier one says nothing
-- about the try that is on its way, so the references of the tries that failed are kept.
alter table refund add column past_references text[] not null default '{}';
-- How often in a row the company gave no valid answer.
alter table refund add column no_answer int not null default 0 check (no_answer >= 0);

-- A payment is asked about for some days from the last time its page was opened, the one not asked longest first.
alter table payment add column page_opened_at timestamptz, add column asked_at timestamptz;
update payment set page_opened_at = now() where status = 'pending' and order_reference is not null;
create index payment_waiting on payment (asked_at nulls first) where status = 'pending' and order_reference is not null;
