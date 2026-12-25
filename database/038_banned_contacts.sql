-- A banned person who deletes the account does not come back with the same number or address. Only the keyed hash
-- is kept, for as long as the encrypted copy of the contact (docs/09-privacy-security.md).
create table banned_contact (
  contact_hash bytea primary key,
  ends_at      timestamptz not null
);
create index banned_contact_end on banned_contact (ends_at);
alter table banned_contact enable row level security;
create policy worker_all on banned_contact to marketplace_worker using (true) with check (true);
comment on table banned_contact is 'staff';
grant select, insert, update, delete on banned_contact to marketplace_worker;

create function contact_banned(hashes bytea[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from banned_contact where contact_hash = any(hashes) and ends_at > now())
$$;
revoke execute on function contact_banned(bytea[]) from public;
grant execute on function contact_banned(bytea[]) to marketplace_app, marketplace_worker;
