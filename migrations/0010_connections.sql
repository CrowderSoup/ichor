-- What the Connections part of the admin needs.

-- As in 0005, with an id for its address in the admin.
CREATE TABLE apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', logo_url TEXT NOT NULL DEFAULT '',
  redirect_uris TEXT NOT NULL DEFAULT '[]', error TEXT NOT NULL DEFAULT '', fetched_at TEXT NOT NULL
);
INSERT INTO apps (client_id, name, logo_url, redirect_uris, error, fetched_at) SELECT client_id, name, logo_url, redirect_uris, error, fetched_at FROM auth_clients;
DROP TABLE auth_clients;
ALTER TABLE apps RENAME TO auth_clients;

-- Every tool that an agent used, for 90 days. Large and secret arguments are left out.
CREATE TABLE agent_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, tool TEXT NOT NULL, arguments TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK (status IN ('ok', 'tool_error', 'error')), message TEXT NOT NULL DEFAULT '', client_name TEXT NOT NULL DEFAULT '',
  token_id INTEGER REFERENCES tokens(id) ON DELETE SET NULL
);
CREATE INDEX agent_log_token ON agent_log (token_id, created_at);
CREATE INDEX agent_log_tool ON agent_log (tool, id DESC);
-- What a client called itself when it connected, because it only says so then.
ALTER TABLE tokens ADD COLUMN client_name TEXT NOT NULL DEFAULT '';

-- Requests to post or sign in that were turned away, for 30 days. Nearly all of them are bots'.
CREATE TABLE failed_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('micropub', 'indieauth')), method TEXT NOT NULL, path TEXT NOT NULL,
  status_code INTEGER NOT NULL, error TEXT NOT NULL DEFAULT '', request_headers TEXT NOT NULL DEFAULT '{}', request_query TEXT NOT NULL DEFAULT '{}',
  request_body TEXT NOT NULL DEFAULT '', response_body TEXT NOT NULL DEFAULT '', remote_addr TEXT NOT NULL DEFAULT '', user_agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX failed_requests_time ON failed_requests (created_at);

-- Now and then the old ones go.
CREATE TRIGGER agent_log_tidy AFTER INSERT ON agent_log WHEN NEW.id % 50 = 0
BEGIN DELETE FROM agent_log WHERE created_at < strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-90 days'); END;
CREATE TRIGGER failed_requests_tidy AFTER INSERT ON failed_requests WHEN NEW.id % 50 = 0
BEGIN DELETE FROM failed_requests WHERE created_at < strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-30 days'); END;
