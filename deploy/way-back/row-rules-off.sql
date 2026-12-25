-- Turns the row rules off for one table, if they stop a part of the site.
-- Put in the name of the table, save the file in database/ with the next free number, and release it.
-- The rules stay written down: "enable row level security" brings them back.
-- Until then the tests row-rules.test.ts and 020_row_rules_test.sql fail and name the table.
alter table the_table disable row level security;
