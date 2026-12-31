-- What Ichor no longer has. Take a backup before this one: there is no way back from it.

-- Visitor numbers.
DROP TABLE visits;
ALTER TABLE site DROP COLUMN analytics_retention_days;

-- Goals and projects as they were before they were plugins. A site that comes from an older version has to run the one before this first, which
-- copies them: this refuses to go on while they aren't copied.
CREATE TABLE copied (is_so INTEGER NOT NULL CHECK (is_so));
INSERT INTO copied SELECT NOT EXISTS (SELECT 1 FROM goals) OR EXISTS (SELECT 1 FROM plugins WHERE name = 'goals' AND version <> '');
INSERT INTO copied SELECT NOT EXISTS (SELECT 1 FROM projects) OR EXISTS (SELECT 1 FROM plugins WHERE name = 'projects' AND version <> '');
DROP TABLE copied;
DROP TRIGGER post_written;
ALTER TABLE posts DROP COLUMN project_id;
DROP TABLE goal_posts;
DROP TABLE goal_items;
DROP TABLE goals;
DROP TABLE hidden_repos;
DROP TABLE skipped_write_ups;
DROP TABLE related_projects;
DROP TABLE commits;
DROP TABLE releases;
DROP TABLE projects;

-- What is known of a post besides its core, by layer: shared ones such as `activity`, and what a plugin has of its own. It was in four places: mf2,
-- the activities table, and what collected posts and themes were given. docs/design/strava.md says why.
DROP TRIGGER plugins_post_changed;
DROP TRIGGER plugins_activity_new;
DROP TRIGGER plugins_activity_gone;
DROP TRIGGER plugins_activity_changed;
ALTER TABLE posts ADD COLUMN layers TEXT NOT NULL DEFAULT '{}';
CREATE TABLE measured AS SELECT p.id, a.activity_type, a.started_at, a.distance_m, a.moving_time_s, a.elevation_m, p.mf2 -> '$.activity[0].properties' AS m
  FROM posts p LEFT JOIN activities a ON a.post_id = p.id WHERE a.id IS NOT NULL OR p.mf2 -> '$.activity' IS NOT NULL;
UPDATE posts SET mf2 = json_remove(mf2, '$.activity'), layers = (
  SELECT json_patch(json_object('activity', json(shared)), iif(own = '{}', '{}', json_object('strava', json(own)))) FROM (
    -- json_patch leaves out what is null.
    SELECT json_patch('{}', json_object(
        'name', m ->> '$.name[0]', 'sport', COALESCE(NULLIF(activity_type, ''), m ->> '$."activity-type"[0]', m ->> '$.name[0]'), 'began', started_at,
        'distance', COALESCE(distance_m, iif(json_valid(m ->> '$."x-distance"[0]'), json(m ->> '$."x-distance"[0]'), NULL)),
        'moving', COALESCE(moving_time_s, iif(json_valid(m ->> '$."x-moving-time"[0]'), json(m ->> '$."x-moving-time"[0]'), NULL)),
        'elapsed', iif(json_valid(m ->> '$."x-elapsed-time"[0]'), json(m ->> '$."x-elapsed-time"[0]'), NULL),
        'climb', COALESCE(elevation_m, iif(json_valid(m ->> '$."x-total-elevation-gain"[0]'), json(m ->> '$."x-total-elevation-gain"[0]'), NULL))
      )) AS shared,
      json_patch('{}', json_object(
        'average_speed', iif(json_valid(m ->> '$."x-average-speed"[0]'), json(m ->> '$."x-average-speed"[0]'), NULL),
        'max_speed', iif(json_valid(m ->> '$."x-max-speed"[0]'), json(m ->> '$."x-max-speed"[0]'), NULL),
        'average_heartrate', iif(json_valid(m ->> '$."x-average-heartrate"[0]'), json(m ->> '$."x-average-heartrate"[0]'), NULL),
        'max_heartrate', iif(json_valid(m ->> '$."x-max-heartrate"[0]'), json(m ->> '$."x-max-heartrate"[0]'), NULL),
        'kudos', iif(json_valid(m ->> '$."x-kudos-count"[0]'), json(m ->> '$."x-kudos-count"[0]'), NULL)
      )) AS own
    FROM measured WHERE id = posts.id))
  WHERE id IN (SELECT id FROM measured);
DROP TABLE measured;
UPDATE posts SET layers = json_set(layers, '$.release', json((
    SELECT json_patch('{}', json_object('tag', f ->> 'tag', 'version', f ->> 'version', 'sha', f ->> 'sha', 'url', f ->> 'url', 'prerelease', f -> 'prerelease',
      'released', f ->> '$.released_at."$date"', 'tagged', f ->> '$.tagged_at."$date"'))
    FROM (SELECT data -> '$.facts' AS f FROM collected_posts WHERE post_id = posts.id))))
  WHERE id IN (SELECT post_id FROM collected_posts WHERE data -> '$.facts' IS NOT NULL);
-- What was collected remembers what it last gave, so that what is changed here stays.
UPDATE collected_posts SET data = json_set(json_remove(data, '$.facts'), '$.layers', json_object('release', json((SELECT layers -> '$.release' FROM posts WHERE id = post_id)))) WHERE data -> '$.facts' IS NOT NULL;
UPDATE post_revisions SET snapshot = json_set(json_remove(snapshot, '$.mf2.activity'), '$.layers', (SELECT json(layers) FROM posts WHERE id = post_id))
  WHERE snapshot IS NOT NULL AND post_id IN (SELECT id FROM posts WHERE layers <> '{}');
CREATE INDEX posts_activity_began ON posts (layers ->> '$.activity.began') WHERE layers ->> '$.activity.began' IS NOT NULL;
CREATE TRIGGER plugins_post_changed AFTER UPDATE OF title, slug, kind, deleted, published_on, subject_id, went_live_at, layers ON posts
WHEN (OLD.published_on IS NOT NULL OR NEW.published_on IS NOT NULL) AND (OLD.title, OLD.slug, OLD.kind, OLD.deleted, OLD.published_on, OLD.subject_id, OLD.went_live_at, OLD.layers) IS NOT (NEW.title, NEW.slug, NEW.kind, NEW.deleted, NEW.published_on, NEW.subject_id, NEW.went_live_at, NEW.layers)
BEGIN UPDATE plugins SET changes = changes + 1; END;

-- Activities are collected posts like any other. No fingerprint means that nobody knows whether one was changed here, and it follows Strava.
INSERT OR IGNORE INTO collected_posts (source, source_id, post_id) SELECT 'strava', strava_id, post_id FROM activities ORDER BY imported_at, id;
UPDATE collected_posts SET data = json_set(data, '$.pictures', json((SELECT synced_photo_ids FROM activities WHERE strava_id = source_id)))
  WHERE source = 'strava' AND source_id IN (SELECT strava_id FROM activities);
DROP TABLE activities;
DELETE FROM jobs WHERE kind = 'strava';
INSERT OR IGNORE INTO plugins (name, version, is_on) SELECT 'strava', '', 1 FROM accounts WHERE network = 'strava';
INSERT OR IGNORE INTO plugin_settings (plugin, name, value) SELECT 'strava', 'posts_itself', 'yes' FROM accounts WHERE network = 'strava' AND auto_post = 1;
UPDATE collector_states SET name = 'strava-new' WHERE name = 'strava';
ALTER TABLE accounts DROP COLUMN auto_post;
-- A picture of a collected post that can't be had is left out. Others become a link in the text.
ALTER TABLE photo_downloads ADD COLUMN is_extra INTEGER NOT NULL DEFAULT 0;

DROP VIEW post_states;
CREATE VIEW post_states AS
SELECT p.id, p.slug, json_object(
    'title', p.title, 'slug', p.slug, 'kind', p.kind, 'content', p.content, 'mf2', json(p.mf2), 'layers', json(p.layers), 'deleted', json(iif(p.deleted, 'true', 'false')),
    'like_of', p.like_of, 'repost_of', p.repost_of, 'in_reply_to', p.in_reply_to, 'bookmark_of', p.bookmark_of, 'published_on', p.published_on,
    'project', p.subject_id,
    'tags', json((SELECT json_group_array(t.tag ORDER BY t.tag) FROM post_tags x JOIN tags t ON t.id = x.tag_id WHERE x.post_id = p.id)),
    'attachments', json((SELECT json_group_array(json_object('asset_id', a.file_id, 'role', a.role, 'sort_order', a.sort_order) ORDER BY a.sort_order, a.id)
      FROM attachments a WHERE a.owner_type = 'post' AND a.owner_id = p.id))
  ) AS state
FROM posts p;
CREATE TRIGGER post_written INSTEAD OF INSERT ON post_writes
BEGIN
  INSERT INTO post_revisions (post_id, created_at, action, summary, snapshot, source, token_id, client_id)
    SELECT s.id, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'), NEW.action, substr(NEW.summary, 1, 255), s.state, NEW.source, NEW.token_id, NEW.client_id
    -- Without an action the change shares the entry of the one before: the writer saves while someone types.
    FROM post_states s WHERE s.id = NEW.post_id AND NEW.action <> '';
  UPDATE posts SET
    title = NEW.state ->> 'title', slug = NEW.state ->> 'slug', kind = NEW.state ->> 'kind', content = NEW.state ->> 'content', mf2 = NEW.state -> 'mf2', layers = COALESCE(NEW.state -> 'layers', '{}'),
    deleted = NEW.state ->> 'deleted', like_of = NEW.state ->> 'like_of', repost_of = NEW.state ->> 'repost_of', in_reply_to = NEW.state ->> 'in_reply_to',
    bookmark_of = NEW.state ->> 'bookmark_of', published_on = strftime('%Y-%m-%dT%H:%M:%f+00:00', NEW.state ->> 'published_on'),
    subject_id = (SELECT id FROM subjects WHERE id = NEW.state ->> 'project'),
    author_id = COALESCE(author_id, (SELECT site_author_id FROM site))
  WHERE id = NEW.post_id;
  INSERT INTO posts (title, slug, kind, content, mf2, layers, like_of, repost_of, in_reply_to, bookmark_of, published_on, subject_id, author_id, source, source_id, source_url)
    SELECT NEW.state ->> 'title', NEW.state ->> 'slug', NEW.state ->> 'kind', NEW.state ->> 'content', NEW.state -> 'mf2', COALESCE(NEW.state -> 'layers', '{}'), NEW.state ->> 'like_of',
      NEW.state ->> 'repost_of', NEW.state ->> 'in_reply_to', NEW.state ->> 'bookmark_of', strftime('%Y-%m-%dT%H:%M:%f+00:00', NEW.state ->> 'published_on'),
      (SELECT id FROM subjects WHERE id = NEW.state ->> 'project'), (SELECT site_author_id FROM site),
      COALESCE(NEW.state ->> '$.collected.source', 'manual'), COALESCE(NEW.state ->> '$.collected.source_id', ''), COALESCE(NEW.state ->> '$.collected.source_url', '')
    WHERE NEW.post_id IS NULL;
  INSERT INTO post_revisions (post_id, created_at, action, summary, source, token_id, client_id)
    SELECT id, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'), NEW.action, substr(NEW.summary, 1, 255), NEW.source, NEW.token_id, NEW.client_id
    FROM posts WHERE NEW.post_id IS NULL AND slug = NEW.state ->> 'slug';
  INSERT INTO tags (tag) SELECT DISTINCT j.value FROM json_each(NEW.state, '$.tags') j WHERE j.value NOT IN (SELECT tag FROM tags);
  DELETE FROM post_tags WHERE post_id = (SELECT id FROM posts WHERE slug = NEW.state ->> 'slug');
  INSERT INTO post_tags (post_id, tag_id)
    SELECT p.id, t.id FROM posts p, tags t WHERE p.slug = NEW.state ->> 'slug' AND t.tag IN (SELECT value FROM json_each(NEW.state, '$.tags'));
  DELETE FROM attachments WHERE owner_type = 'post' AND owner_id = (SELECT id FROM posts WHERE slug = NEW.state ->> 'slug');
  INSERT INTO attachments (owner_type, owner_id, file_id, role, sort_order)
    SELECT 'post', p.id, f.id, j.value ->> 'role', j.value ->> 'sort_order'
    FROM json_each(NEW.state, '$.attachments') j JOIN files f ON f.id = j.value ->> 'asset_id' JOIN posts p ON p.slug = NEW.state ->> 'slug' ORDER BY j.key;
  -- What a collector wrote is remembered in the same breath, so nothing is ever collected twice.
  INSERT INTO collected_posts (source, source_id, post_id, fingerprint, withdrawn, data)
    SELECT NEW.state ->> '$.collected.source', NEW.state ->> '$.collected.source_id', p.id, NEW.state ->> '$.collected.fingerprint', NEW.state ->> '$.collected.withdrawn', NEW.state -> '$.collected.data'
    FROM posts p WHERE p.slug = NEW.state ->> 'slug' AND NEW.state -> 'collected' IS NOT NULL
    ON CONFLICT (source, source_id) DO UPDATE SET post_id = excluded.post_id, fingerprint = excluded.fingerprint, withdrawn = excluded.withdrawn, data = excluded.data;
END;

-- Every plugin is on or off. What it shows is in plugin_shown.
UPDATE plugins SET is_on = 0 WHERE is_on IS NULL;
ALTER TABLE plugins DROP COLUMN shown;
