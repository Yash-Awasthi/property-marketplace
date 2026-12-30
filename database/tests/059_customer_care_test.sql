-- Rule tests for 059_customer_care.sql.
select expect_refused('a call has a time', $$insert into care_request (account_id, kind, topic, subject) select id, 'call', 'listing', 'Help with my plot' from account limit 1$$, 'only_a_call_has_a_time');
select expect_refused('a question has none', $$insert into care_request (account_id, kind, topic, subject, call_at) select id, 'write', 'listing', 'Help with my plot', now() from account limit 1$$, 'only_a_call_has_a_time');
select expect_refused('a subject says something', $$insert into care_request (account_id, kind, topic, subject) select id, 'write', 'listing', '     ' from account limit 1$$, 'care_request_subject_check');
select expect('a number is not given to nobody', (select care_number(gen_random_uuid())) is null);
select expect('one open call for each person', exists (select 1 from pg_indexes where indexname = 'care_one_open_call' and indexdef like '%UNIQUE%'));
