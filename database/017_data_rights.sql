-- Signing in stops a deletion that waits (apps/server/src/account-end.ts). Every way of signing in makes a session.

create function keep_account() returns trigger language plpgsql as $$
begin
  update account set delete_after = null where id = new.account_id and delete_after > now();
  return null;
end $$;
revoke execute on function keep_account() from public;
create trigger session_keeps_account after insert on session for each row execute function keep_account();

-- Deletions from before were done at once, and their requests are over.
update data_request d set completed_at = a.deleted_at from account a
where a.id = d.account_id and d.kind = 'delete' and d.completed_at is null and a.status = 'deleted';
