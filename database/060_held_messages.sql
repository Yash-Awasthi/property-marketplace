-- Chat messages that were not delivered, because they lead to a deal outside the site. One that a reviewer releases
-- becomes a message with the same id. A message the checks were unsure about is delivered, and a copy waits for a sample.

create table held_message (
  id               uuid primary key,
  conversation_id  uuid not null references conversation(id),
  sender_id        uuid not null references account(id),
  body             text not null check (length(btrim(body)) between 1 and 4000),
  reason           text not null check (reason in ('contact', 'split_number', 'unlisted', 'leaving', 'model', 'unsure')),
  state            text not null default 'held' check (state in ('held', 'review', 'released', 'confirmed', 'sample')),
  asked_at         timestamptz,
  decided_by       uuid references account(id),
  decided_at       timestamptz,
  created_at       timestamptz not null default now(),
  constraint decided_by_somebody check ((state in ('released', 'confirmed')) = (decided_by is not null))
);
create index held_message_sender on held_message (sender_id, created_at desc);
create index held_message_chat on held_message (conversation_id, created_at desc);
create index held_message_waiting on held_message (coalesce(asked_at, created_at), id) where state in ('review', 'sample');
create index held_message_decider on held_message (decided_by) where decided_by is not null;

grant select, insert, update on held_message to marketplace_app, marketplace_worker;
grant delete on held_message to marketplace_worker;
comment on table held_message is 'private';
alter table held_message enable row level security;
create policy worker_all on held_message to marketplace_worker using (true) with check (true);
create policy system_all on held_message to marketplace_app
  using ((select acting_system())) with check ((select acting_system()));
-- Staff see one only when its sender asked for a look, when the same person had several, or as a sample.
create policy staff_read on held_message for select to marketplace_app
  using ((select is_staff()) and state <> 'held');
create policy staff_update on held_message for update to marketplace_app
  using ((select is_staff()) and state in ('review', 'sample')) with check ((select is_staff()));
create policy own_read on held_message for select to marketplace_app using (sender_id = (select current_account()));
create policy own_insert on held_message for insert to marketplace_app
  with check (sender_id = (select current_account()) and state in ('held', 'sample'));
create policy own_update on held_message for update to marketplace_app
  using (sender_id = (select current_account()) and state = 'held')
  with check (sender_id = (select current_account()) and state = 'review');

alter table fraud_signal drop constraint fraud_signal_kind_check;
alter table fraud_signal add constraint fraud_signal_kind_check check (kind in (
  'odd_price', 'same_message', 'same_number', 'same_paper', 'linked_accounts', 'false_sales', 'far_area', 'price_jump',
  'deal_disputed', 'contact_sharing'));
