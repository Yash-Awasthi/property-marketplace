-- Browser notices end with the session that asked for them, however it ends. Rows from before name no session: the
-- browser registers again at its next visit.
delete from push_subscription;
alter table push_subscription add column session_id uuid references session(id) on delete cascade;
create index push_subscription_session on push_subscription (session_id);
