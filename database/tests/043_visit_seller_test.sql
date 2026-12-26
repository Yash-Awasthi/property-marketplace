insert into visit (id, conversation_id, starts_at, status, proposed_by, seller_id) values
  ('00000000-0000-7000-8000-000000004301', '00000000-0000-7000-8000-0000000000e1', now(), 'completed',
   '00000000-0000-7000-8000-000000000003', '00000000-0000-7000-8000-000000000002');
select expect_error('a review is not about a seller who was not there', $$insert into review (visit_id, author_id, subject_id, rating, body) values
  ('00000000-0000-7000-8000-000000004301', '00000000-0000-7000-8000-000000000003', '00000000-0000-7000-8000-000000000001', 5, 'Good and honest')$$);
insert into review (visit_id, author_id, subject_id, rating, body) values
  ('00000000-0000-7000-8000-000000004301', '00000000-0000-7000-8000-000000000003', '00000000-0000-7000-8000-000000000002', 5, 'Good and honest');
select expect('a review is about the seller of the visit', (
  select count(*) = 1 from review where visit_id = '00000000-0000-7000-8000-000000004301'));