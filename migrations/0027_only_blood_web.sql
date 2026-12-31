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
CREATE TRIGGER post_written INSTEAD OF INSERT ON post_writes
BEGIN
  INSERT INTO post_revisions (post_id, created_at, action, summary, snapshot, source, token_id, client_id)
    SELECT s.id, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'), NEW.action, substr(NEW.summary, 1, 255), s.state, NEW.source, NEW.token_id, NEW.client_id
    -- Without an action the change shares the entry of the one before: the writer saves while someone types.
    FROM post_states s WHERE s.id = NEW.post_id AND NEW.action <> '';
  UPDATE posts SET
    title = NEW.state ->> 'title', slug = NEW.state ->> 'slug', kind = NEW.state ->> 'kind', content = NEW.state ->> 'content', mf2 = NEW.state -> 'mf2',
    deleted = NEW.state ->> 'deleted', like_of = NEW.state ->> 'like_of', repost_of = NEW.state ->> 'repost_of', in_reply_to = NEW.state ->> 'in_reply_to',
    bookmark_of = NEW.state ->> 'bookmark_of', published_on = strftime('%Y-%m-%dT%H:%M:%f+00:00', NEW.state ->> 'published_on'),
    subject_id = (SELECT id FROM subjects WHERE id = NEW.state ->> 'project'),
    author_id = COALESCE(author_id, (SELECT site_author_id FROM site))
  WHERE id = NEW.post_id;
  INSERT INTO posts (title, slug, kind, content, mf2, like_of, repost_of, in_reply_to, bookmark_of, published_on, subject_id, author_id, source, source_id, source_url)
    SELECT NEW.state ->> 'title', NEW.state ->> 'slug', NEW.state ->> 'kind', NEW.state ->> 'content', NEW.state -> 'mf2', NEW.state ->> 'like_of',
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
  INSERT INTO activities (post_id, strava_id, activity_type, started_at, distance_m, moving_time_s, elevation_m, metrics_synced_at, imported_at)
    SELECT p.id, a.value ->> 'id', a.value ->> 'type', a.value ->> 'started_at', a.value ->> 'distance', a.value ->> 'moving_time', a.value ->> 'climb', strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'), strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')
    FROM posts p, json_each(json_array(NEW.state -> '$.collected.activity')) a WHERE p.slug = NEW.state ->> 'slug' AND NEW.state -> '$.collected.activity' IS NOT NULL
    ON CONFLICT (post_id) DO UPDATE SET activity_type = excluded.activity_type, started_at = excluded.started_at, distance_m = excluded.distance_m, moving_time_s = excluded.moving_time_s, elevation_m = excluded.elevation_m, metrics_synced_at = excluded.metrics_synced_at;
END;

-- Every plugin is on or off. What it shows is in plugin_shown.
UPDATE plugins SET is_on = 0 WHERE is_on IS NULL;
ALTER TABLE plugins DROP COLUMN shown;
