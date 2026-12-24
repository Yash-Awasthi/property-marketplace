-- What the program may do that 003 and 008 did not foresee.

-- A call needs a confirmed phone on both sides. The hash itself stays hidden, so only yes or no comes out.
create function account_has_phone(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account where id = who and phone_hash is not null)
$$;
revoke all on function account_has_phone(uuid) from public;
grant execute on function account_has_phone(uuid) to marketplace_app, marketplace_worker;

-- A month without a record that counts has no price, so its row goes.
grant delete on locality_price to marketplace_worker;
