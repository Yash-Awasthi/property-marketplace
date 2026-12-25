-- What a payment needs once real money moves.

-- Whom the invoice names. Asked on the way to the payment page.
alter table payment add column bill_to jsonb;
-- The same order paid a second time. The money goes back, so it gets no invoice.
alter table payment add column second_of uuid references payment(id);
alter table payment drop constraint payment_check1;
alter table payment add constraint payment_paid_is_whole check (status <> 'paid'
  or (paid_at is not null and provider_reference is not null and (invoice_number is not null or second_of is not null)));

alter table refund add column next_try_at timestamptz not null default now();
alter table refund add column completed_at timestamptz;
create index refund_open on refund (next_try_at) where status in ('approved', 'sent');
