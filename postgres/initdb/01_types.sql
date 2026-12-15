-- 01_types.sql
-- Composite type for addresses

CREATE TYPE address_t AS (
    street      TEXT,
    city        TEXT,
    postal_code TEXT
);
