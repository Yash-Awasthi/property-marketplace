-- Rule tests for 025_search_facets.sql. Run after the others.
\set ON_ERROR_STOP on
set client_min_messages = notice;

select expect('a home without facts has no marks', property_marks(null, '{}') = '{}');
select expect('facts become marks', property_marks(7, '{"furnishing": "full", "facing": "ne", "floor": 4, "parking": 2, "bathrooms": 2}')
  @> array['bed:5', 'furnishing:full', 'facing:ne', 'floor:middle', 'parking', 'bath:1', 'bath:2']);
select expect('no place to park is no mark', not property_marks(2, '{"parking": 0}') @> array['parking']);
select expect('the ground floor and the cellar are one', property_marks(null, '{"floor": 0}') = '{floor:ground}' and property_marks(null, '{"floor": -2}') = '{floor:ground}');
select expect('a high floor', property_marks(null, '{"floor": 10}') = '{floor:high}');

delete from search_change;
update offer set seller_role = 'broker', brokerage_paise = 5 where id = (select id from offer where status = 'live' limit 1);
select expect('a new brokerage reaches the prepared rows',
  (select count(*) from search_change) = (select least(count(*), 1) from offer where status = 'live'));
