-- When a browser's name was first seen, so that no more than so many are new in a day (app/visits.blood).
ALTER TABLE agents ADD COLUMN first_seen TEXT NOT NULL DEFAULT '';
CREATE INDEX agents_by_day ON agents(first_seen);
