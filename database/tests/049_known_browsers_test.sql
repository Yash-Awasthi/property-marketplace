set role marketplace_app;
set app.system = 'on';
select expect('no browser has ended yet', (select bool_and(browser_epoch = 0) from account));
reset app.system;
reset role;
