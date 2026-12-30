-- What the owner set for a plugin on its page. Secrets are encrypted with CONNECTION_KEY, as tokens of accounts are, and the plugin
-- never sees them. A variable on the Worker wins from what is here.
CREATE TABLE plugin_settings (plugin TEXT NOT NULL REFERENCES plugins(name) ON DELETE CASCADE, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (plugin, name)) WITHOUT ROWID;
