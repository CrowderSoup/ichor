-- What a plugin's rows were before someone did something, for a day, so that it can be undone. And its card on Today.
CREATE TABLE plugin_undo (id TEXT PRIMARY KEY, plugin TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL) WITHOUT ROWID;
ALTER TABLE plugins ADD COLUMN today TEXT NOT NULL DEFAULT 'null';
