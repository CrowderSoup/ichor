-- What only the admin needs.

-- Which optional sections show: {"projects": true}. One without a choice shows once it is used.
ALTER TABLE site ADD COLUMN admin_sections TEXT NOT NULL DEFAULT '{}';

-- How each collector's last run went.
CREATE TABLE collector_states (
  name TEXT PRIMARY KEY, cursor TEXT NOT NULL DEFAULT '{}', last_success_at TEXT, last_error_at TEXT, last_error TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID;

-- A public project whose repo turned private. Its page stays up until the owner decides.
CREATE TABLE hidden_repos (project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, noticed_at TEXT NOT NULL);

-- Busy weeks that the owner won't write about: the Monday of the last one.
CREATE TABLE skipped_write_ups (project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, through TEXT NOT NULL);
