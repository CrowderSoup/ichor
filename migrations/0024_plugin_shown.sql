-- What plugins say the site should show, a row for each name that themes know and for each page, so that a page only reads its
-- own. `print` is a hash of it: what is the same isn't written again. `plugins.shown` had all of it at once, and goes in a later release.
CREATE TABLE plugin_shown (
  id INTEGER PRIMARY KEY, plugin TEXT NOT NULL REFERENCES plugins(name) ON DELETE CASCADE, at TEXT NOT NULL, value TEXT NOT NULL, print TEXT NOT NULL DEFAULT '',
  UNIQUE (plugin, at)
);
INSERT INTO plugin_shown (plugin, at, value) SELECT name, 'goals', json_extract(shown, '$.goals') FROM plugins WHERE json_extract(shown, '$.goals') IS NOT NULL;
-- What the owner set for a plugin, as JSON. No secrets.
ALTER TABLE plugins ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';

-- What turns private is gone from the site at once, and not when the plugin gets to it.
CREATE TRIGGER subjects_hide_shown AFTER UPDATE OF is_public ON subjects WHEN OLD.is_public = 1 AND NEW.is_public = 0
BEGIN DELETE FROM plugin_shown WHERE plugin = NEW.plugin; END;
CREATE TRIGGER subjects_forget_shown AFTER DELETE ON subjects WHEN OLD.is_public = 1
BEGIN DELETE FROM plugin_shown WHERE plugin = OLD.plugin; END;
