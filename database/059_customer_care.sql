-- Questions to customer care, and calls that owners ask for. A complaint about somebody is a report, not a question.

create table care_request (
  id          uuid primary key default uuidv7(),
  number      bigint generated always as identity unique,
  account_id  uuid not null references account(id),
  kind        text not null check (kind in ('write', 'call')),
  topic       text not null check (topic in ('listing', 'approval', 'payment', 'refund', 'sign_in', 'advert', 'other')),
  subject     text not null check (length(btrim(subject)) between 5 and 120),
  offer_id    uuid references offer(id),
  state       text not null default 'open' check (state in ('open', 'answered', 'closed')),
  -- When the owner wants to be called.
  call_at     timestamptz,
  called_by   uuid references account(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint only_a_call_has_a_time check ((kind = 'call') = (call_at is not null))
);
create index care_request_mine on care_request (account_id, number desc);
create index care_request_open on care_request (coalesce(call_at, updated_at), id) where state = 'open';
create index care_request_offer on care_request (offer_id) where offer_id is not null;
create index care_request_called_by on care_request (called_by) where called_by is not null;
create unique index care_one_open_call on care_request (account_id) where kind = 'call' and state = 'open';

create table care_message (
  id          uuid primary key default uuidv7(),
  request_id  uuid not null references care_request(id),
  author_id   uuid references account(id),
  from_staff  boolean not null,
  body        text not null check (length(btrim(body)) between 2 and 3000),
  created_at  timestamptz not null default now()
);
create index care_message_request on care_message (request_id, created_at);
create index care_message_author on care_message (author_id);

-- The website cannot read the number of another person. This gives one of them: of an owner who asked for a call, to the
-- staff member who has the case now.
create function care_number(request uuid) returns bytea
language sql stable security definer set search_path = public as $$
  select a.phone_encrypted from care_request c join account a on a.id = c.account_id
    join queue_claim q on q.queue = 'care' and q.case_id = c.id and q.staff_id = current_account() and q.ends_at > now()
  where c.id = request and c.kind = 'call' and c.state = 'open' and c.account_id <> current_account() and is_staff()
$$;
revoke execute on function care_number(uuid) from public;
grant execute on function care_number(uuid) to marketplace_app;

grant select, insert, update, delete on care_request, care_message to marketplace_app, marketplace_worker;

comment on table care_request is 'private';
comment on table care_message is 'private';

do $$
declare t text;
begin
  foreach t in array array['care_request', 'care_message'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t);
    execute format('create policy staff_read on %I for select to marketplace_app using ((select is_staff()))', t);
  end loop;
end $$;
create policy staff_update on care_request for update to marketplace_app using ((select is_staff())) with check ((select is_staff()));
create policy own_read on care_request for select to marketplace_app using (account_id = (select current_account()));
create policy own_insert on care_request for insert to marketplace_app with check (account_id = (select current_account()));
create policy own_update on care_request for update to marketplace_app
  using (account_id = (select current_account())) with check (account_id = (select current_account()));
create policy staff_insert on care_message for insert to marketplace_app
  with check ((select is_staff()) and from_staff and author_id = (select current_account()));
create policy own_read on care_message for select to marketplace_app
  using (request_id in (select id from care_request where account_id = (select current_account())));
create policy own_insert on care_message for insert to marketplace_app
  with check (author_id = (select current_account()) and not from_staff
    and request_id in (select id from care_request where account_id = (select current_account())));
