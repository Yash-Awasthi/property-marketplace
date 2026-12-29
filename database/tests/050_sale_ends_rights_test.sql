-- Rule tests for 050_sale_ends_rights.sql.
select expect_refused('only a title is held together', $$insert into authority (offer_id, kind, says_joint) select id, 'power_of_attorney', true from offer limit 1$$, 'joint_is_a_title');
select expect('each owner is asked once about one offer', exists (select 1 from pg_indexes where indexname = 'sale_report_open_owner' and indexdef like '%UNIQUE%(offer_id, owner_id)%'));
select expect('silence is an answer of its own', (select pg_get_constraintdef(oid) like '%none%' from pg_constraint where conname = 'sale_report_answer_check'));
