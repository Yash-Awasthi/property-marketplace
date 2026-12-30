select expect_refused('a capture has a code of four digits', $$
  insert into capture (offer_id, token_hash, code, made_by, expires_at)
  select id, '\x01', '12a4', seller_id, now() from offer limit 1
$$, 'capture_code_check');
select expect_refused('a question for a capture has a time', $$
  update offer set capture_asked = 'please' where id = (select id from offer limit 1)
$$, 'capture_asked_has_a_time');
