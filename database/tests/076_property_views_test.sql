select count_viewers(array[id, id, id], array['\x01', '\x01', '\x02']::bytea[]) from property order by id limit 1;
select expect('an account counts once for a property', (select views_of(id) = 2 from property order by id limit 1));
select count_viewers(array[id], array['\x01']::bytea[]) from property order by id limit 1;
select expect('and never again', (select views_of(id) = 2 from property order by id limit 1));
select expect('a property that nobody opened has none', views_of('00000000-0000-7000-8000-00000000ffff') = 0);
select expect_error('a mark cannot be added past the function', $$set local role marketplace_app; insert into property_viewer values ('00000000-0000-7000-8000-00000000ffff', '\x01')$$);
