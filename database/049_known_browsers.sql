-- The browsers an account signed in with are known by a mark in a cookie. A new phone number or email ends all of them.
alter table account add column browser_epoch int not null default 0;
comment on column account.browser_epoch is 'Part of the mark of a known browser. One more ends every mark.';
grant select (browser_epoch) on account to marketplace_app;
