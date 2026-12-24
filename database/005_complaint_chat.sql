-- A report about a message names its chat, so a reviewer can ask to open it.
alter table complaint add column conversation_id uuid references conversation(id);
