-- A reviewer can refuse a paper they have open. Requires 009_launch_rules.sql. Only adds.

-- Row rules let only the owner write a paper. Gives back the file to delete, or nothing while it is held.
create function refuse_document(target uuid, why text) returns text
language sql security definer set search_path = public as $$
  update document set state = 'rejected', rejected_reason = why, delete_after = null
  where id = target and state = 'ready' and account_id <> current_account()
    and is_reviewer() and staff_may_open('document', id)
  returning case when held_for_case is null and not is_held(account_id) then storage_key end
$$;
revoke execute on function refuse_document(uuid, text) from public;
grant execute on function refuse_document(uuid, text) to marketplace_app;
