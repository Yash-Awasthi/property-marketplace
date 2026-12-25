-- Rule tests for 034_second_plan.sql. Run after the tests before it.
insert into property_identity values ('unit|T1|A-101', 'unit', '00000000-0000-7000-8000-0000000000c1'), ('unit|T1|A-101', 'unit', '00000000-0000-7000-8000-0000000000c2');
select expect('two flats may share a key', (select count(*) = 2 from property_identity where key = 'unit|T1|A-101'));
select expect_error('two plots with one khasra may not', $$insert into property_identity values ('khasra|T1|48/1', 'khasra', '00000000-0000-7000-8000-0000000000c2')$$);
