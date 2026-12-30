insert into complaint (category, subject_type, subject_id, description, acknowledge_by, resolve_by, resolved_at, outcome)
select 'fake_listing', 'offer', id, 'Rule 073', now(), now(), '2020-01-02', 'upheld' from offer order by id limit 1;
select expect('an upheld report keeps who it was against', (select c.against_id = o.seller_id from complaint c
  join offer o on o.id = c.subject_id where c.description = 'Rule 073'));
update complaint set outcome = 'not_upheld' where description = 'Rule 073';
select expect('and forgets it when the decision is changed', (select against_id is null from complaint where description = 'Rule 073'));
update complaint set outcome = 'upheld' where description = 'Rule 073';
delete from complaint where description = 'Rule 073';
select expect('the account keeps the time when the report is deleted',
  (select a.trust_from = '2020-01-02' from account a join (select seller_id from offer order by id limit 1) o on o.seller_id = a.id));
