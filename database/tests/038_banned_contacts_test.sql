insert into banned_contact values ('\x3801', now() + interval '1 day'), ('\x3802', now() - interval '1 day');
select expect('a banned contact is known by any of its hashes', contact_banned(array['\x3809', '\x3801']::bytea[]));
select expect('a ban on a contact ends', not contact_banned(array['\x3802']::bytea[]));
select expect('the application cannot list them', not has_table_privilege('marketplace_app', 'banned_contact', 'select'));
