-- Plugins (docs/design/plugins.md) and the version whose tables were made. Those are called plugin_<name>_<table>, and
-- app/plugins/ makes them, not a migration.
CREATE TABLE plugins (name TEXT PRIMARY KEY, version TEXT NOT NULL) WITHOUT ROWID;
