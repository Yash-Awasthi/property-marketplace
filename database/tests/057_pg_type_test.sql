-- Rule tests for 057_pg_type.sql.
select expect('a paying guest house is a type of property', 'pg' = any(enum_range(null::property_type)::text[]));
