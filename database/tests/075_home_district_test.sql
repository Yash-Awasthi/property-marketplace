insert into locality (id, official_code, state_code, district, name_en, name_hi, kind)
  values ('00000000-0000-7000-8000-000000007501', 'T75', 'CG', 'Raipur', 'Rule 075', 'Rule 075', 'district');
update account set home_district_id = '00000000-0000-7000-8000-000000007501' where id = '00000000-0000-7000-8000-000000000003';
select expect('the server may read the chosen district', has_column_privilege('marketplace_app', 'account', 'home_district_id', 'select'));
select expect_error('a district that does not exist is refused', $$update account set home_district_id = '00000000-0000-7000-8000-000000007599'$$);
delete from locality where id = '00000000-0000-7000-8000-000000007501';
select expect('the account stays when its district goes', (select home_district_id is null from account where id = '00000000-0000-7000-8000-000000000003'));
