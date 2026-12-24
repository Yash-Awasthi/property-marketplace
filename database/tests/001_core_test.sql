-- Rule tests for 001_core.sql. Run on an empty database after the schema.
-- Every block raises an error if a rule is not enforced.
\set ON_ERROR_STOP on
set client_min_messages = notice;

create function expect_error(label text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    raise notice 'ok: % [%]', label, sqlerrm;
    return;
  end;
  raise exception 'NOT ENFORCED: %', label;
end $$;

create function expect(label text, passed boolean) returns void language plpgsql as $$
begin
  if passed is not true then raise exception 'FAILED: %', label; end if;
  raise notice 'ok: %', label;
end $$;

insert into account (id, phone_hash, display_name) values
  ('00000000-0000-7000-8000-000000000001', '\x01', 'Owner'),
  ('00000000-0000-7000-8000-000000000002', '\x02', 'Broker'),
  ('00000000-0000-7000-8000-000000000003', '\x03', 'Buyer');
insert into state_rule_set (id, state_code, version, open_to_public, rules, sources, reviewed_by, effective_from)
  values ('00000000-0000-7000-8000-0000000000a1', 'CG', 1, true, '{}', '[]', 'test', '2026-01-01');
insert into locality (id, official_code, state_code, district, name_en, name_hi)
  values ('00000000-0000-7000-8000-0000000000b1', 'T1', 'CG', 'Raipur', 'Tekari', 'टेकारी');
insert into property (id, type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft, boundary) values
  ('00000000-0000-7000-8000-0000000000c1', 'plot', 'CG', '00000000-0000-7000-8000-0000000000b1', 'Plot 1, Tekari, Raipur', '492001', 21.2514, 81.6296, 'map', 1500, '((81.6295,21.2513),(81.6297,21.2513),(81.6297,21.2515),(81.6295,21.2515))'),
  ('00000000-0000-7000-8000-0000000000c2', 'plot', 'CG', '00000000-0000-7000-8000-0000000000b1', 'Plot 2, Tekari, Raipur', '492001', 21.2514, 81.6300, 'map', 1500, '((81.6299,21.2513),(81.6301,21.2513),(81.6301,21.2515),(81.6299,21.2515))');
insert into property_identity values ('khasra|T1|48/1', 'khasra', '00000000-0000-7000-8000-0000000000c1');
insert into offer (id, property_id, seller_id, seller_role, intent, status, price_paise) values
  ('00000000-0000-7000-8000-0000000000d1', '00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-000000000001', 'owner', 'sale', 'checking', 150000000),
  ('00000000-0000-7000-8000-0000000000d2', '00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-000000000002', 'broker', 'sale', 'checking', 155000000);

select expect('two sellers share one property', (select count(*) = 2 from offer where property_id = '00000000-0000-7000-8000-0000000000c1'));
select expect_error('same land cannot be a second property', $$insert into property_identity values ('khasra|T1|48/1', 'khasra', '00000000-0000-7000-8000-0000000000c2')$$);
select expect_error('seller cannot repeat an open offer', $$insert into offer (property_id, seller_id, seller_role, intent, status, price_paise) values ('00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-000000000001', 'owner', 'sale', 'draft', 1)$$);
select expect_error('unchecked offer cannot go live', $$update offer set status = 'live' where id = '00000000-0000-7000-8000-0000000000d1'$$);
select expect_error('property needs coordinates', $$insert into property (type, state_code, locality_id, typed_address, pin_code, location_from, area_sqft) values ('plot', 'CG', '00000000-0000-7000-8000-0000000000b1', 'Plot 3, Tekari, Raipur', '492001', 'map', 1000)$$);
select expect_error('property needs a real PIN code', $$update property set pin_code = '012345' where id = '00000000-0000-7000-8000-0000000000c1'$$);
select expect_error('coordinates must be near India', $$update property set latitude = 51.5 where id = '00000000-0000-7000-8000-0000000000c1'$$);
select expect_error('zero price is refused', $$update offer set price_paise = 0 where id = '00000000-0000-7000-8000-0000000000d1'$$);
select expect_error('state cannot open without review', $$insert into state_rule_set (state_code, version, open_to_public, rules, sources, effective_from) values ('KL', 1, true, '{}', '[]', '2026-01-01')$$);
select expect_error('live rent needs deposit and maintenance', $$insert into offer (property_id, seller_id, seller_role, intent, status, price_paise, rule_set_id, authority_checked_at, availability_confirmed_at, published_at) values ('00000000-0000-7000-8000-0000000000c2', '00000000-0000-7000-8000-000000000001', 'owner', 'rent', 'live', 1000000, '00000000-0000-7000-8000-0000000000a1', now(), now(), now())$$);

update offer set status = 'live', rule_set_id = '00000000-0000-7000-8000-0000000000a1', authority_checked_at = now(), availability_confirmed_at = now(), published_at = now() where id = '00000000-0000-7000-8000-0000000000d1';
update offer set price_paise = 140000000 where id = '00000000-0000-7000-8000-0000000000d1';
select expect('price history is automatic', (select array_agg(price_paise order by id) = '{150000000,140000000}' from price_history where offer_id = '00000000-0000-7000-8000-0000000000d1'));
select expect('status history is automatic', (select count(*) = 2 from offer_event where offer_id = '00000000-0000-7000-8000-0000000000d1'));
select expect_error('price history cannot be edited', $$update price_history set price_paise = 1$$);
select expect_error('price history cannot be deleted', $$delete from price_history$$);

insert into audit_event (action, subject_type) values ('test', 'offer');
select expect_error('audit cannot be deleted', $$delete from audit_event$$);
insert into consent (account_id, purpose, notice_version, language, given) values ('00000000-0000-7000-8000-000000000003', 'alerts', '1', 'hi', true);
select expect_error('consent record cannot be edited', $$update consent set given = false$$);

insert into conversation (id, offer_id, buyer_id, seller_id) values ('00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-0000000000d1', '00000000-0000-7000-8000-000000000003', '00000000-0000-7000-8000-000000000001');
insert into message values ('00000000-0000-7000-8000-0000000000e1', 1, '00000000-0000-7000-8000-0000000000f1', '00000000-0000-7000-8000-000000000003', 'text', 'नमस्ते');
select expect_error('repeated message is refused', $$insert into message values ('00000000-0000-7000-8000-0000000000e1', 2, '00000000-0000-7000-8000-0000000000f1', '00000000-0000-7000-8000-000000000003', 'text', 'again')$$);
select expect_error('seller cannot chat with self', $$insert into conversation (offer_id, buyer_id, seller_id) values ('00000000-0000-7000-8000-0000000000d1', '00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-000000000001')$$);

select expect('neighbouring plots do not overlap', (select not a.boundary && b.boundary from property a, property b where a.id = '00000000-0000-7000-8000-0000000000c1' and b.id = '00000000-0000-7000-8000-0000000000c2'));
select expect('encroaching boundary is found', (select count(*) = 1 from property where boundary && '((81.62965,21.2514),(81.62985,21.2514),(81.62985,21.2516),(81.62965,21.2516))'::polygon));
select expect('Hindi name is searchable', (select count(*) = 1 from locality where name_hi % 'टेकारी'));

update property set status = 'merged', merged_into = '00000000-0000-7000-8000-0000000000c1' where id = '00000000-0000-7000-8000-0000000000c2';
select expect_error('merged property must name its target', $$update property set merged_into = null where id = '00000000-0000-7000-8000-0000000000c2'$$);
