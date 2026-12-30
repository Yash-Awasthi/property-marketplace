select expect('every place for adverts starts closed', (select count(*) = 3 and bool_and(not enabled) from product_setting
  where name in ('advert_sides', 'advert_banner', 'advert_popup')));
