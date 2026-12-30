select expect('a signed consent is a kind of paper', exists (
  select 1 from pg_constraint where conname = 'authority_kind_check' and pg_get_constraintdef(oid) like '%signed_consent%'));
select expect('a signed consent names no account', exists (
  select 1 from pg_constraint where conname = 'signed_consent_is_a_paper'));
