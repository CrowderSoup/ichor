-- What Ichor no longer has. Take a backup before this one: there is no way back from it.

-- Visitor numbers.
DROP TABLE visits;
ALTER TABLE site DROP COLUMN analytics_retention_days;
