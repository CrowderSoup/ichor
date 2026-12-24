-- Visits no longer say what a browser called itself, only whether someone was using one (visit.js). Those without
-- any name were counted as people until now, and every browser has one.
UPDATE visits SET is_bot = 1 WHERE is_bot = 0 AND agent_id IN (SELECT id FROM agents WHERE name = '');
DROP INDEX visits_by_agent;
ALTER TABLE visits DROP COLUMN agent_id;
DROP TABLE agents;
ALTER TABLE site DROP COLUMN bot_rule;
ALTER TABLE site DROP COLUMN filters_bots;
-- How many pages one visitor asked for just now (app/visits.blood).
CREATE INDEX visits_by_visitor ON visits(visitor, started_at);
