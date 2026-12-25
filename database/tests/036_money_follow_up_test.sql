select expect_error('the count of missing answers never falls below none',
  $$insert into refund (payment_id, amount_paise, reason, automatic, due_at, no_answer)
    values ('00000000-0000-7000-8000-00000000d031', 1, 'x', true, now(), -1)$$);
select expect('a new payment was not asked about yet', (select bool_and(asked_at is null and page_opened_at is null) from payment));
