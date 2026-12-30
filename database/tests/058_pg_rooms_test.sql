-- Rule tests for 058_pg_rooms.sql.
select expect_refused('a room is for one person at least', $$insert into pg_room (offer_id, sharing, price_paise, deposit_paise, free_beds) select id, 0, 600000, 0, 1 from offer limit 1$$, 'pg_room_sharing_check');
select expect_refused('no fewer than no free beds', $$insert into pg_room (offer_id, sharing, price_paise, deposit_paise, free_beds) select id, 2, 600000, 0, -1 from offer limit 1$$, 'pg_room_free_beds_check');
select expect_refused('a lease ends', $$insert into authority (offer_id, kind, result) select id, 'lease', 'passed' from offer limit 1$$, 'lease_that_passed_ends');
select expect('marks of a paying guest house', property_marks(null, '{"forWhom": "women", "meals": "two"}') @> '{for:women,meals}');
select expect('a house without meals has no mark for them', not property_marks(null, '{"meals": "none"}') @> '{meals}');
select expect('others are not told the rooms of a draft', (select relrowsecurity from pg_class where relname = 'pg_room'));
