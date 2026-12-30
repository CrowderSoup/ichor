-- What a plugin gives themes, as JSON, and the day it was made for. `changes` counts what may make it different, and
-- `seen` is how far that was when it was made.
ALTER TABLE plugins ADD COLUMN shown TEXT NOT NULL DEFAULT '{}';
ALTER TABLE plugins ADD COLUMN shown_day TEXT NOT NULL DEFAULT '';
ALTER TABLE plugins ADD COLUMN changes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plugins ADD COLUMN seen INTEGER NOT NULL DEFAULT -1;

-- What a plugin can ask about is in these tables, and there are many ways to change them. Drafts don't count: nobody
-- else sees them, and the writer saves them every few seconds.
CREATE TRIGGER plugins_post_new AFTER INSERT ON posts WHEN NEW.published_on IS NOT NULL
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_post_gone AFTER DELETE ON posts WHEN OLD.published_on IS NOT NULL
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_post_changed AFTER UPDATE OF title, slug, kind, deleted, published_on, project_id, went_live_at ON posts
WHEN (OLD.published_on IS NOT NULL OR NEW.published_on IS NOT NULL) AND (OLD.title, OLD.slug, OLD.kind, OLD.deleted, OLD.published_on, OLD.project_id, OLD.went_live_at) IS NOT (NEW.title, NEW.slug, NEW.kind, NEW.deleted, NEW.published_on, NEW.project_id, NEW.went_live_at)
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_tag_new AFTER INSERT ON post_tags WHEN EXISTS (SELECT 1 FROM posts WHERE id = NEW.post_id AND published_on IS NOT NULL)
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_tag_gone AFTER DELETE ON post_tags WHEN EXISTS (SELECT 1 FROM posts WHERE id = OLD.post_id AND published_on IS NOT NULL)
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_activity_new AFTER INSERT ON activities
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_activity_gone AFTER DELETE ON activities
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_activity_changed AFTER UPDATE OF post_id, activity_type, started_at, distance_m, moving_time_s, elevation_m ON activities
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_project_changed AFTER UPDATE OF is_public ON projects WHEN OLD.is_public IS NOT NEW.is_public
BEGIN UPDATE plugins SET changes = changes + 1; END;
CREATE TRIGGER plugins_site_changed AFTER UPDATE OF activity_units, clock_changes ON site
WHEN (OLD.activity_units, OLD.clock_changes) IS NOT (NEW.activity_units, NEW.clock_changes)
BEGIN UPDATE plugins SET changes = changes + 1; END;
