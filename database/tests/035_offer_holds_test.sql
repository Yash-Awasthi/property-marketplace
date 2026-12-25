select expect_error('a registration number has a sane length',
  $$insert into authority (offer_id, kind, reference) select id, 'rera_project', repeat('9', 61) from offer limit 1$$);
select expect('no cancelled check counts any more', not exists (
  select 1 from site_visit where result = 'passed' and cancelled_at is not null and (expires_at is null or expires_at > now())));
