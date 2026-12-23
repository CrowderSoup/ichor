-- Who reads the site. What a visitor's browser calls itself is kept once, with what the owner decided about it.
CREATE TABLE agents (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  -- Visits of an ignored one aren't recorded, and a trusted one is never taken for a bot.
  standing TEXT NOT NULL DEFAULT '' CHECK (standing IN ('', 'ignored', 'trusted')),
  decided_at TEXT
);
CREATE TABLE visits (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  agent_id INTEGER NOT NULL REFERENCES agents(id),
  -- Made from the address they came from with the site's secret, so it can be counted and not read.
  visitor TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  status INTEGER,
  is_bot INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL
);
CREATE INDEX visits_by_time ON visits(started_at);
CREATE INDEX visits_by_path ON visits(path);
CREATE INDEX visits_by_agent ON visits(agent_id);
-- What a bot calls itself, as a regular expression.
ALTER TABLE site ADD COLUMN bot_rule TEXT NOT NULL DEFAULT '';
ALTER TABLE site ADD COLUMN filters_bots INTEGER NOT NULL DEFAULT 0;
