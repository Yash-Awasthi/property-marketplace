-- A click on a local advert may open WhatsApp of the number that the business chose to be public.
alter table campaign drop constraint campaign_opens_check;
alter table campaign add constraint campaign_opens_check check (opens in ('website', 'map', 'phone', 'whatsapp', 'page'));

-- How often a listing stood above the results of a search on this day.
alter table offer_day add column tops int not null default 0 check (tops >= 0);
