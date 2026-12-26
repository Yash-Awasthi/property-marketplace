select expect('a subscription goes with its session', (
  select confdeltype = 'c' from pg_constraint where conrelid = 'push_subscription'::regclass and confrelid = 'session'::regclass));
