-- Rules on every table with private rows. A query that forgets its condition finds nothing of others.
--
-- The program tells the database for whom it works (app.account_id, set by apps/server/src/acting.ts).
-- Some work needs rows of others by its nature: counting the checks of a seller, telling the other side
-- something, finding the same property twice. That code says so with app.system for exactly those queries.

create function acting_system() returns boolean language sql stable as $$
  select coalesce(current_setting('app.system', true), '') = 'on'
$$;

create function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_role where account_id = current_account() and role in ('reviewer', 'support', 'admin'))
$$;
revoke execute on function acting_system(), is_staff() from public;
grant execute on function acting_system(), is_staff() to marketplace_app, marketplace_worker;

-- What each table is. The test row-rules.test.ts reads the comments and accepts nothing else.
do $$
declare
  t record;
begin
  for t in select * from (values
    -- name, the rows a person may read, the rows a person may write, whether staff may read, whether staff may write
    ('account_role',       'account_id = (select current_account())', null, true, false),
    ('session',            'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('passkey',            'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('passkey_challenge',  'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('request_key',        'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('consent',            'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('account_storage',    'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('notification',       'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('notification_choice', 'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('push_subscription',  'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('saved_property',     'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('saved_search',       'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('comparison_item',    'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('state_interest',     'account_id = (select current_account())', 'account_id = (select current_account())', false, false),
    ('account_block',      'blocker_id = (select current_account())', 'blocker_id = (select current_account())', false, false),
    ('data_request',       'account_id = (select current_account())', 'account_id = (select current_account())', true, true),
    ('verification',       'account_id = (select current_account())', 'account_id = (select current_account())', true, true),
    ('referral',           'account_id = (select current_account())', 'account_id = (select current_account())', true, false),
    ('payment',            'account_id = (select current_account())', 'account_id = (select current_account())', true, false),
    ('subscription',       'account_id = (select current_account())', 'account_id = (select current_account())', true, false),
    ('campaign',           'account_id = (select current_account())', 'account_id = (select current_account())', true, true),
    ('refund',             'payment_id in (select id from payment where account_id = (select current_account()))', null, true, true),
    -- The rest of an offer is public or was. A draft is nobody else's business.
    ('offer',              'status <> ''draft'' or seller_id = (select current_account())', 'seller_id = (select current_account())', true, true),
    ('offer_check',        'offer_id in (select id from offer where seller_id = (select current_account()))', null, true, true),
    ('authority',          'granted_by = (select current_account()) or offer_id in (select id from offer where seller_id = (select current_account()))',
                           'granted_by = (select current_account()) or offer_id in (select id from offer where seller_id = (select current_account()))', true, true),
    ('offer_paper',        'offer_id in (select id from offer where seller_id = (select current_account()))',
                           'offer_id in (select id from offer where seller_id = (select current_account()))', true, true),
    ('live_video_check',   'offer_id in (select id from offer where seller_id = (select current_account()))',
                           'offer_id in (select id from offer where seller_id = (select current_account()))', true, true),
    ('site_visit',         'offer_id in (select id from offer where seller_id = (select current_account()))',
                           'offer_id in (select id from offer where seller_id = (select current_account()))', true, true),
    ('sale_report',        'reported_by = (select current_account()) or owner_id = (select current_account())',
                           'reported_by = (select current_account()) or owner_id = (select current_account())', false, false),
    -- The rules of the chat decide which of these a person sees.
    ('visit',              'conversation_id in (select id from conversation where (select current_account()) in (buyer_id, seller_id))',
                           'conversation_id in (select id from conversation where (select current_account()) in (buyer_id, seller_id))', true, true),
    -- A visit that is called off ends the links of both sides.
    ('visit_share',        'visit_id in (select v.id from visit v join conversation c on c.id = v.conversation_id where (select current_account()) in (c.buyer_id, c.seller_id))',
                           'visit_id in (select v.id from visit v join conversation c on c.id = v.conversation_id where (select current_account()) in (c.buyer_id, c.seller_id))', false, false),
    ('call_record',        'conversation_id in (select id from conversation where (select current_account()) in (buyer_id, seller_id))
                              or live_video_check_id in (select id from live_video_check)',
                           'conversation_id in (select id from conversation where (select current_account()) in (buyer_id, seller_id))
                              or live_video_check_id in (select id from live_video_check)', false, false),
    ('recording',          'call_id in (select id from call_record)', 'call_id in (select id from call_record)', false, false),
    ('review',             'hidden_at is null or author_id = (select current_account()) or subject_id = (select current_account())',
                           'author_id = (select current_account()) or subject_id = (select current_account())', true, true),
    ('complaint',          'raised_by = (select current_account())', 'raised_by = (select current_account())', true, true),
    ('complaint_reply',    'complaint_id in (select id from complaint where raised_by = (select current_account()))',
                           'complaint_id in (select id from complaint where raised_by = (select current_account()))', true, true),
    ('complaint_appeal',   'raised_by = (select current_account()) or complaint_id in (select id from complaint where raised_by = (select current_account()))',
                           'raised_by = (select current_account())', true, true),
    ('complaint_file',     'complaint_id in (select id from complaint where raised_by = (select current_account()))',
                           'complaint_id in (select id from complaint where raised_by = (select current_account()))', true, true),
    ('property_correction', 'requested_by = (select current_account())', 'requested_by = (select current_account())', true, true),
    -- Photos that wait, were refused or are hidden belong to the seller and to staff.
    ('media',              '(state = ''ready'' and hidden_until is null) or offer_id in (select id from offer where seller_id = (select current_account()))',
                           'offer_id in (select id from offer where seller_id = (select current_account()))', true, true)
  ) as x(name, own_read, own_write, staff_read, staff_write)
  loop
    execute format('alter table %I enable row level security', t.name);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('create policy own_read on %I for select to marketplace_app using (%s)', t.name, t.own_read);
    if t.own_write is not null then
      execute format('create policy own_insert on %I for insert to marketplace_app with check (%s)', t.name, t.own_write);
      execute format('create policy own_update on %I for update to marketplace_app using (%s) with check (%s)', t.name, t.own_write, t.own_write);
      execute format('create policy own_delete on %I for delete to marketplace_app using (%s)', t.name, t.own_write);
    end if;
    if t.staff_read then
      execute format('create policy staff_read on %I for select to marketplace_app using ((select is_staff()))', t.name);
    end if;
    if t.staff_write then
      execute format('create policy staff_insert on %I for insert to marketplace_app with check ((select is_staff()))', t.name);
      execute format('create policy staff_update on %I for update to marketplace_app using ((select is_staff())) with check ((select is_staff()))', t.name);
      execute format('create policy staff_delete on %I for delete to marketplace_app using ((select is_staff()))', t.name);
    end if;
    execute format('comment on table %I is %L', t.name, 'private');
  end loop;

  -- Only staff and the program itself. A person learns the outcome from their own rows.
  for t in select unnest(array['fraud_signal', 'match_decision', 'staff_approval', 'queue_claim', 'state_rule_proposal',
    'place_import', 'property_merge', 'property_identity', 'land_record', 'audit_event', 'property_change']) as name
  loop
    execute format('alter table %I enable row level security', t.name);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('create policy staff_all on %I to marketplace_app using ((select is_staff())) with check ((select is_staff()))', t.name);
    execute format('comment on table %I is %L', t.name, 'staff');
  end loop;

  -- Only the program itself.
  for t in select unnest(array['sign_in_code', 'rate_limit', 'payment_notice', 'search_change']) as name
  loop
    execute format('alter table %I enable row level security', t.name);
    execute format('create policy worker_all on %I to marketplace_worker using (true) with check (true)', t.name);
    execute format('create policy system_all on %I to marketplace_app using ((select acting_system())) with check ((select acting_system()))', t.name);
    execute format('comment on table %I is %L', t.name, 'staff');
  end loop;
end $$;

-- Only an administrator changes who is staff.
create policy admin_insert on account_role for insert to marketplace_app with check ((select is_admin()));
create policy admin_delete on account_role for delete to marketplace_app using ((select is_admin()));

-- History is written by triggers in the name of whoever made the change.
create policy anyone_adds on property_change for insert to marketplace_app with check (true);
create policy anyone_adds on audit_event for insert to marketplace_app with check (true);

-- Rules from before this migration.
comment on table document is 'private';
comment on table conversation is 'private';
comment on table message is 'private';
comment on table nominee is 'private';
comment on table contact_change is 'private';
comment on table property_submission is 'private';
comment on table security_event is 'staff';
comment on table staff_access is 'staff';
comment on table legal_order is 'staff';
comment on table legal_hold is 'staff';
comment on table data_incident is 'staff';
comment on table data_incident_person is 'staff';

-- Anyone may read every row. Private columns of these are closed by grants.
do $$
declare
  t text;
begin
  foreach t in array array['account', 'property', 'locality', 'locality_price', 'place', 'plan', 'product_setting', 'professional',
    'state_rule_set', 'trust_report', 'search_row', 'price_history', 'offer_event', 'offer_day', 'offer_view', 'system_run', 'schema_migration']
  loop
    execute format('comment on table %I is %L', t, 'public');
  end loop;
end $$;
