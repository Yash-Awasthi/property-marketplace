select expect_refused('an answer to feedback has a name', $$
  insert into feedback (rating, state) values (3, 'done')
$$, 'decided_by_somebody');
