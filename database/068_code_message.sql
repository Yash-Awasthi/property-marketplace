-- WhatsApp says seconds later that a number does not have it. The code then goes again by SMS, as a new one.

alter table sign_in_code add column message_id text;
alter table sign_in_code add column used_for text check (used_for in ('sign_in', 'fresh', 'contact'));
create unique index sign_in_code_message on sign_in_code (message_id) where message_id is not null;
comment on column sign_in_code.message_id is 'The number WhatsApp gave the message, until its fate is known.';
