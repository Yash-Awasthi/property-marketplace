select expect('a message of WhatsApp belongs to one code', exists (
  select 1 from pg_indexes where indexname = 'sign_in_code_message' and indexdef like '%UNIQUE%'));
