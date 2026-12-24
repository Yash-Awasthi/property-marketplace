-- Rule tests for 013_state_opening.sql. Run after the 001 to 012 tests.
-- People: ...01 is the owner, ...901 is another reviewer.
\set ON_ERROR_STOP on
set client_min_messages = notice;

insert into state_rule_proposal (id, state_code, open_to_public, rules, sources, reviewed_by, effective_from, reason, requested_by) values
  ('00000000-0000-7000-8000-000000001301', 'GA', true, '{}', '[]', 'x', '2026-01-01', 'open it', '00000000-0000-7000-8000-000000000001');
select expect_refused('one proposal waits for a state', $$insert into state_rule_proposal (state_code, open_to_public, rules, sources, reviewed_by, effective_from, reason, requested_by) values ('GA', false, '{}', '[]', 'x', '2026-01-01', 'close it', '00000000-0000-7000-8000-000000000001')$$, 'state_rule_proposal_waiting');
select expect_refused('nobody approves their own proposal', $$update state_rule_proposal set decision = 'approved', decided_by = requested_by, decided_at = now() where id = '00000000-0000-7000-8000-000000001301'$$, 'proposal_needs_second_person');
select expect_refused('a decision names who and when', $$update state_rule_proposal set decision = 'refused' where id = '00000000-0000-7000-8000-000000001301'$$, 'state_rule_proposal_check');
update state_rule_proposal set decision = 'refused', decided_by = requested_by, decided_at = now() where id = '00000000-0000-7000-8000-000000001301';
select expect('the one who asked can take it back', (select decision = 'refused' from state_rule_proposal where id = '00000000-0000-7000-8000-000000001301'));
