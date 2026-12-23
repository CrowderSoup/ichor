-- What the Site page of the admin changes and the first tables didn't have.
ALTER TABLE site ADD COLUMN show_social_replies INTEGER NOT NULL DEFAULT 1;
-- Visits older than this are deleted. 0 keeps them all.
ALTER TABLE site ADD COLUMN analytics_retention_days INTEGER NOT NULL DEFAULT 90;
ALTER TABLE hcards ADD COLUMN bday TEXT;
ALTER TABLE hcards ADD COLUMN anniversary TEXT;
CREATE TABLE hcard_emails (id INTEGER PRIMARY KEY, hcard_id INTEGER NOT NULL REFERENCES hcards(id) ON DELETE CASCADE, value TEXT NOT NULL);
