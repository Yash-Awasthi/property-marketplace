
select expect('an advert may open WhatsApp', exists (
  select 1 from pg_constraint where conname = 'campaign_opens_check' and pg_get_constraintdef(oid) like '%whatsapp%'));
