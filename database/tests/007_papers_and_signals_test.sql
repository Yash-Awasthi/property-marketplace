-- Rule tests for 007_papers_and_signals.sql. Run after the 001 to 006 tests.
-- ...701 was sent in the chat by its owner, the buyer. ...702 is the seller's and only named by the buyer.
-- ...703 is named too, but it is not a chat file.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into document (id, account_id, kind, storage_key) values
  ('00000000-0000-7000-8000-000000000701', '00000000-0000-7000-8000-000000000003', 'chat', 'k701'),
  ('00000000-0000-7000-8000-000000000702', '00000000-0000-7000-8000-000000000001', 'chat', 'k702'),
  ('00000000-0000-7000-8000-000000000703', '00000000-0000-7000-8000-000000000003', 'title', 'k703');
insert into message (conversation_id, sequence, id, sender_id, kind, body, details) values
  ('00000000-0000-7000-8000-0000000000e1', 101, uuidv7(), '00000000-0000-7000-8000-000000000003', 'document', 'file', '{"documentId": "00000000-0000-7000-8000-000000000701"}'),
  ('00000000-0000-7000-8000-0000000000e1', 102, uuidv7(), '00000000-0000-7000-8000-000000000003', 'document', 'file', '{"documentId": "00000000-0000-7000-8000-000000000702"}'),
  ('00000000-0000-7000-8000-0000000000e1', 103, uuidv7(), '00000000-0000-7000-8000-000000000003', 'document', 'file', '{"documentId": "00000000-0000-7000-8000-000000000703"}');

set role marketplace_app;
select set_config('app.account_id', '00000000-0000-7000-8000-000000000001', false);
select expect('the other member opens a file sent in the chat', (select count(*) = 1 from document where id = '00000000-0000-7000-8000-000000000701'));
select expect('a paper that is not a chat file stays closed', (select count(*) = 0 from document where id = '00000000-0000-7000-8000-000000000703'));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000003', false);
select expect('naming the paper of another person opens nothing', (select count(*) = 0 from document where id = '00000000-0000-7000-8000-000000000702'));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000401', false);
select expect('an outsider opens no chat file', (select count(*) = 0 from document where id = '00000000-0000-7000-8000-000000000701'));
select set_config('app.account_id', '00000000-0000-7000-8000-000000000002', false);
select expect('staff with the chat opened see its file', (select count(*) = 1 from document where id = '00000000-0000-7000-8000-000000000701'));
reset role;

select expect_refused('a staff photo names a real person', $$insert into media (offer_id, kind, added_by) values ('00000000-0000-7000-8000-0000000000d1', 'photo', uuidv7())$$, 'media_added_by_fkey');

insert into offer_paper (offer_id, kind, document_id) values ('00000000-0000-7000-8000-0000000000d1', 'title', '00000000-0000-7000-8000-000000000411');
select expect('a listed paper waits for a decision', (select result = 'pending' from offer_paper));
select expect_refused('a listed paper is a real file', $$insert into offer_paper (offer_id, kind, document_id) values ('00000000-0000-7000-8000-0000000000d1', 'title', uuidv7())$$, 'offer_paper_document_id_fkey');
select expect_refused('a listed paper needs its file', $$insert into offer_paper (offer_id, kind) values ('00000000-0000-7000-8000-0000000000d1', 'title')$$, 'column "document_id"');
select expect_refused('a listed paper is for a real offer', $$insert into offer_paper (offer_id, kind, document_id) values (uuidv7(), 'title', '00000000-0000-7000-8000-000000000411')$$, 'offer_paper_offer_id_fkey');
select expect_refused('a paper is decided by a real person', $$update offer_paper set decided_by = uuidv7()$$, 'offer_paper_decided_by_fkey');

set role marketplace_app;
insert into fraud_signal (kind, account_id, fingerprint) values ('same_number', '00000000-0000-7000-8000-000000000003', 'f1');
reset role;
select expect('the application raises a signal', (select count(*) = 1 from fraud_signal where fingerprint = 'f1'));
select expect_refused('only known signals are kept', $$insert into fraud_signal (kind, account_id, fingerprint) values ('mood', '00000000-0000-7000-8000-000000000003', 'f2')$$, 'fraud_signal_kind_check');
select expect_refused('a signal is raised once', $$insert into fraud_signal (kind, account_id, fingerprint) values ('same_number', '00000000-0000-7000-8000-000000000003', 'f1')$$, 'fraud_signal_fingerprint_key');
select expect_refused('nobody decides a signal about themselves', $$update fraud_signal set decided_by = account_id where fingerprint = 'f1'$$, 'fraud_signal_check');
select expect('only the worker removes messages', not has_table_privilege('marketplace_app', 'message', 'delete') and has_table_privilege('marketplace_worker', 'message', 'delete'));
select expect('only the worker ends signals and listed papers', (select bool_and(not has_table_privilege('marketplace_app', name, 'delete') and has_table_privilege('marketplace_worker', name, 'delete')) from unnest(array['fraud_signal', 'offer_paper']) as name));
