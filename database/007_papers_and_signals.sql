-- Files in chats ------------------------------------------------------------
create index message_document on message ((details ->> 'documentId')) where kind = 'document';

-- Row rules on message already limit this to the two members, or staff with the chat opened for a report.
-- The sender must own the file, so naming somebody else's paper in a message opens nothing.
create policy chat_document on document for select to marketplace_app using (
  kind = 'chat' and exists (
    select 1 from message m
    where m.kind = 'document' and m.details ->> 'documentId' = document.id::text and m.sender_id = document.account_id
  )
);

-- Photos taken by staff on a visit ------------------------------------------
alter table media add column added_by uuid references account(id);

-- The state's document checklist ---------------------------------------------
create table offer_paper (
  id          uuid primary key default uuidv7(),
  offer_id    uuid not null references offer(id),
  kind        text not null,
  document_id uuid not null references document(id),
  result      check_result not null default 'pending',
  decided_by  uuid references account(id),
  decided_at  timestamptz,
  note        text,
  created_at  timestamptz not null default now()
);
create index offer_paper_latest on offer_paper (offer_id, kind, created_at desc);
create index offer_paper_waiting on offer_paper (created_at) where result = 'pending';

-- Unusual behaviour for a person to look at. Nothing happens by itself. ------
create table fraud_signal (
  id          uuid primary key default uuidv7(),
  kind        text not null check (kind in ('odd_price', 'same_message', 'same_number', 'same_paper')),
  account_id  uuid not null references account(id),
  offer_id    uuid references offer(id),
  details     jsonb not null default '{}',
  fingerprint text not null unique,
  created_at  timestamptz not null default now(),
  decided_by  uuid references account(id),
  decided_at  timestamptz,
  note        text,
  check (decided_by is distinct from account_id)
);
create index fraud_signal_waiting on fraud_signal (created_at) where decided_at is null;
alter table document add column content_hash bytea;
create index document_content on document (content_hash) where content_hash is not null;

grant select, insert, update on offer_paper, fraud_signal to marketplace_app, marketplace_worker;
grant delete on message to marketplace_worker;
