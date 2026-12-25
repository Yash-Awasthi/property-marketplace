-- Rule tests for 019_search_row.sql. Run after the tests before it.
\set ON_ERROR_STOP on
set client_min_messages = notice;

select expect('two places in one deep square have one number',
  map_square(81.62960001, 21.25140001) = map_square(81.6296, 21.2514));
select expect('a coarser square is the number shifted', (
  select bool_and((map_square(lng, lat) >> (2 * step)) = (map_square(floor(lng / size) * size + size / 2, floor(lat / size) * size + size / 2) >> (2 * step)))
  from (values (81.6296, 21.2514), (68.01, 6.01), (97.99, 37.99)) at(lng, lat),
    generate_series(4, 20, 4) as step, lateral (select 360 / 2.0 ^ (24 - step) as size) s));

begin;
delete from search_change;
update offer set price_paise = price_paise + 1 where id = (select id from offer where status = 'live' limit 1);
select expect('a new price marks the property', (select count(*) from search_change) = (select count(*) from (select 1 from offer where status = 'live' limit 1) x));
delete from search_change;
update offer set price_paise = coalesce(price_paise, 0) + 1 where status = 'draft';
select expect('a draft marks nothing', not exists (select 1 from search_change));
update property set updated_at = now();
select expect('a change nobody sees marks nothing', not exists (select 1 from search_change));
rollback;

set role marketplace_app;
select expect('the website reads the rows', (select count(*) >= 0 from search_row));
select expect_refused('and does not write them', $$delete from search_row$$, 'permission denied');
select expect_refused('nor sees the list of changes', $$select 1 from search_change$$, 'permission denied');
reset role;
