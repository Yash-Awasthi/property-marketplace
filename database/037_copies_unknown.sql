-- A login that may not read the state of the copies sees it as null. Such a copy counts as one that is behind,
-- because no row at all would say that there is no copy to wait for.
create or replace function copy_positions() returns table (replay_lsn pg_lsn)
language sql security definer set search_path = pg_catalog as $$
  select case when r.state is not null then r.replay_lsn end from pg_stat_replication r
  where r.state = 'streaming' or r.state is null
$$;
