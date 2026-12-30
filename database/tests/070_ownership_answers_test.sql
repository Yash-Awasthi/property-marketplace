select expect_refused('an answer has its day', $$update offer set ownership = '{"allAgree":"yes","ownerDied":"no","loan":"no","courtCase":"no"}'
  where id = '00000000-0000-7000-8000-0000000000d1'$$, 'ownership_is_complete');
select expect_refused('all four are answered', $$update offer set ownership_at = now(), ownership = '{"allAgree":"yes"}'
  where id = '00000000-0000-7000-8000-0000000000d1'$$, 'ownership_is_complete');
select expect_refused('nothing else is kept', $$update offer set ownership_at = now(),
  ownership = '{"allAgree":"yes","ownerDied":"no","loan":"no","courtCase":"no","more":"x"}'
  where id = '00000000-0000-7000-8000-0000000000d1'$$, 'ownership_is_complete');
select expect_refused('only known answers', $$update offer set ownership_at = now(),
  ownership = '{"allAgree":"yes","ownerDied":"no","loan":"perhaps","courtCase":"no"}'
  where id = '00000000-0000-7000-8000-0000000000d1'$$, 'ownership_is_complete');
select expect_refused('an empty answer is none', $$update offer set ownership_at = now(),
  ownership = '{"allAgree":"yes","ownerDied":"no","loan":null,"courtCase":"no"}'
  where id = '00000000-0000-7000-8000-0000000000d1'$$, 'ownership_is_complete');
update offer set ownership_at = now(), ownership = '{"allAgree":"yes","ownerDied":"no","loan":"yes","courtCase":"unknown"}'
  where id = '00000000-0000-7000-8000-0000000000d1';
select expect('four answers with a day are kept', (select ownership ->> 'loan' = 'yes' from offer where id = '00000000-0000-7000-8000-0000000000d1'));
insert into offer_check (offer_id, kind) values ('00000000-0000-7000-8000-0000000000d1', 'ownership');
