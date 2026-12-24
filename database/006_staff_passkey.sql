-- A text message can be intercepted, so staff work opens only in a session started with a passkey.
alter table session add column with_passkey boolean not null default false;
