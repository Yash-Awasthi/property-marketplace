select expect_refused('an advert is about one thing', $$
  insert into campaign (account_id, is_project, area, budget_paise, starts_at, ends_at)
  select seller_id, false, '{}', 10000, now(), now() + interval '1 day' from offer limit 1
$$, 'about_an_offer_or_a_business');
select expect_refused('a business is approved by somebody', $$
  insert into business (account_id, name, category, about, state)
  select seller_id, 'Painters', 'painter', 'We paint houses', 'approved' from offer limit 1
$$, 'decided_by_somebody');
