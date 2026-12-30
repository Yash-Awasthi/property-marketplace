-- Safe to run again. A changed password takes effect at the next start.
\getenv api_password API_PASSWORD
\getenv worker_password WORKER_PASSWORD
select 'create role api login' where not exists (select 1 from pg_roles where rolname = 'api') \gexec
select 'create role worker login' where not exists (select 1 from pg_roles where rolname = 'worker') \gexec
grant marketplace_app to api;
grant marketplace_worker to worker;
alter role api password :'api_password';
alter role worker password :'worker_password';
alter role api set statement_timeout = '10s';
alter role api set idle_in_transaction_session_timeout = '15s';
alter role worker set statement_timeout = '10s';
alter role worker set idle_in_transaction_session_timeout = '15s';
