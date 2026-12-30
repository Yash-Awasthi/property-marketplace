-- A reviewer can ask for a live check of land, where the state asks for one only in a case of doubt.
alter table offer add column live_check_asked text
  constraint live_check_asked_says_why check (length(btrim(live_check_asked)) between 1 and 2000);
comment on column offer.live_check_asked is 'What the reviewer wants to see. Empty when nobody asked.';
