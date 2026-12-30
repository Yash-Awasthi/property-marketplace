-- Rule tests for 056_asked_live_check.sql.
select expect_refused('a reviewer says why land must be seen', $$update offer set live_check_asked = ' ' where id = (select id from offer limit 1)$$, 'live_check_asked_says_why');
