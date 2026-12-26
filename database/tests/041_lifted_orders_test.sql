insert into legal_order (id, kind, authority, reference, demand, subject_type, received_at, due_at, recorded_by, action, outcome, decided_by, decided_at)
values ('00000000-0000-7000-8000-000000004101', 'court', 'High Court', 'X/41', 'Remove it', 'other', now(), now() + interval '3 hours',
  '00000000-0000-7000-8000-000000000001', 'removed', 'Done', '00000000-0000-7000-8000-000000000001', now());
select expect_error('an order is lifted only with the number of the new one', $$update legal_order set lifted_at = now(), lifted_by = '00000000-0000-7000-8000-000000000001' where id = '00000000-0000-7000-8000-000000004101'$$);
update legal_order set lift_reference = 'X/42', lifted_at = now(), lifted_by = '00000000-0000-7000-8000-000000000001'
  where id = '00000000-0000-7000-8000-000000004101';
select expect('a lifted order names who lifted it', (select lifted_by is not null from legal_order where reference = 'X/41'));
