-- Alone, because a new value cannot be used in the transaction that adds it.
alter type property_type add value if not exists 'pg';
