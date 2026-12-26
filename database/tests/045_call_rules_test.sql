-- 941 is the video check of an offer of the owner, 902 is staff who does not do it.
insert into account (id, phone_hash, display_name) values ('00000000-0000-7000-8000-000000000452', '\x0452', 'Other staff');
insert into account_role (account_id, role) values ('00000000-0000-7000-8000-000000000452', 'reviewer');
create function pg_temp.sees_check() returns boolean language sql as $$
  select exists (select 1 from call_record where live_video_check_id = '00000000-0000-7000-8000-000000000941') $$;

set role marketplace_app;
set app.account_id = '00000000-0000-7000-8000-000000000452';
select expect('staff who do not do a video check do not see its call', not pg_temp.sees_check());
select expect('nor the calls of a chat', (select count(*) = 0 from call_record));
reset app.account_id;
reset role;
-- An earlier test left the offer to an office that nobody works in.
update offer set organisation_id = null where id = '00000000-0000-7000-8000-0000000000d1';
select set_config('app.account_id', (select seller_id::text from offer o join live_video_check l on l.offer_id = o.id where l.id = '00000000-0000-7000-8000-000000000941'), false);
set role marketplace_app;
select expect('the seller sees the call of the own video check', pg_temp.sees_check());
reset app.account_id;
reset role;
