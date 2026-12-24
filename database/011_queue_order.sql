-- The queues of papers show first what needs a careful look. Requires 009_launch_rules.sql. Only adds.

-- Row rules hide a paper until it is opened. Its place in the queue needs this one fact before that.
create function paper_looks_first(item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select look_first from document where id = item), false)
$$;
revoke execute on function paper_looks_first(uuid) from public;
grant execute on function paper_looks_first(uuid) to marketplace_app;
