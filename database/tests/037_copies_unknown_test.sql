select expect('without a copy nothing is behind', (select count(*) = 0 from copy_positions()));
select expect('only the worker asks for the copies', not has_function_privilege('marketplace_app', 'copy_positions()', 'execute')
  and has_function_privilege('marketplace_worker', 'copy_positions()', 'execute'));
