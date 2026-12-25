insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-00000000a032', '\x32', 'Linked');
insert into fraud_signal (kind, account_id, fingerprint, score) values ('linked_accounts', '00000000-0000-7000-8000-00000000a032', 'f032', 70);
select expect('linked accounts are a known signal', (select count(*) = 1 from fraud_signal where fingerprint = 'f032'));
select expect_refused('linked accounts have a score', $$insert into fraud_signal (kind, account_id, fingerprint) values ('linked_accounts', '00000000-0000-7000-8000-00000000a032', 'f033')$$, 'linked_accounts_have_a_score');
