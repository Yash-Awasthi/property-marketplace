-- Tables that everybody may read have no row rules. What staff keep there, only staff and the program change.
do $$
declare
  t text;
begin
  foreach t in array array['plan', 'product_setting', 'state_rule_set', 'professional', 'locality', 'place']
  loop
    execute format('create trigger decided_change before insert or update or delete on %I
      for each statement execute function decided_by(''staff'')', t);
  end loop;
end $$;

-- Only the worker and the release write these.
revoke insert, update on trust_report, locality_price, schema_migration from marketplace_app;

-- A person changes their own account, and never whether it is restricted or gone.
create trigger decided_insert before insert on account for each row when (
  new.status <> 'active' or num_nonnulls(new.restricted_reason, new.restricted_until, new.deleted_at) > 0)
  execute function decided_by('staff');
create trigger decided_update before update on account for each row when (
  old.id is distinct from current_account()
  or (new.status, new.restricted_reason, new.restricted_until, new.deleted_at)
    is distinct from (old.status, old.restricted_reason, old.restricted_until, old.deleted_at))
  execute function decided_by('staff');

create trigger decided_insert before insert on property for each row when (new.status <> 'open' or new.merged_into is not null)
  execute function decided_by('staff');
create trigger decided_update before update on property for each row when (
  (new.status, new.merged_into) is distinct from (old.status, old.merged_into))
  execute function decided_by('staff');

-- The alarm about many openings looks whether it was given already.
create policy program_reads on security_event for select to marketplace_app using ((select acting_system()));
