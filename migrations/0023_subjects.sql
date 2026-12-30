-- What a post can be about, such as a project. Ichor has to know this itself, because a release or a digest can only be seen if
-- what it is about can. `details` is what themes get to know of it.
CREATE TABLE subjects (
  id INTEGER PRIMARY KEY, plugin TEXT NOT NULL, row_id INTEGER NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL, path TEXT NOT NULL DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 0, place INTEGER NOT NULL DEFAULT 0, details TEXT NOT NULL DEFAULT '{}', UNIQUE (plugin, row_id), UNIQUE (plugin, slug)
);
ALTER TABLE posts ADD COLUMN subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL;
CREATE INDEX posts_subject ON posts (subject_id) WHERE subject_id IS NOT NULL;

-- Until projects are a plugin, these keep up with them. The ids are the same, so the history of posts still means the same.
INSERT INTO subjects (id, plugin, row_id, name, slug, path, is_public, place, details)
  SELECT pr.id, 'projects', pr.id, pr.name, pr.slug, '/projects/' || pr.slug || '/', pr.is_public, pr.sort_order,
    json_object('id', pr.id, 'name', pr.name, 'slug', pr.slug, 'family', pr.family, 'status', pr.status, 'description', pr.description,
      'stack', json(pr.stack), 'color', pr.color, 'repo_url', pr.repo_url, 'live_url', pr.live_url, 'runs_on', pr.runs_on, 'forge', pr.forge, 'sort_order', pr.sort_order,
      'featured', json(CASE pr.featured WHEN 1 THEN 'true' ELSE 'false' END), 'started_on', CASE WHEN pr.started_on IS NOT NULL THEN json_object('$date', pr.started_on) END,
      'logo_url', COALESCE((SELECT '/media/' || key FROM files WHERE id = pr.logo_id), ''))
  FROM projects pr;
CREATE TRIGGER subjects_project_new AFTER INSERT ON projects
BEGIN
  INSERT INTO subjects (id, plugin, row_id, name, slug, path, is_public, place, details)
    VALUES (NEW.id, 'projects', NEW.id, NEW.name, NEW.slug, '/projects/' || NEW.slug || '/', NEW.is_public, NEW.sort_order,
    json_object('id', NEW.id, 'name', NEW.name, 'slug', NEW.slug, 'family', NEW.family, 'status', NEW.status, 'description', NEW.description,
      'stack', json(NEW.stack), 'color', NEW.color, 'repo_url', NEW.repo_url, 'live_url', NEW.live_url, 'runs_on', NEW.runs_on, 'forge', NEW.forge, 'sort_order', NEW.sort_order,
      'featured', json(CASE NEW.featured WHEN 1 THEN 'true' ELSE 'false' END), 'started_on', CASE WHEN NEW.started_on IS NOT NULL THEN json_object('$date', NEW.started_on) END,
      'logo_url', COALESCE((SELECT '/media/' || key FROM files WHERE id = NEW.logo_id), '')));
END;
CREATE TRIGGER subjects_project_changed AFTER UPDATE ON projects
BEGIN
  UPDATE subjects SET name = NEW.name, slug = NEW.slug, path = '/projects/' || NEW.slug || '/', is_public = NEW.is_public, place = NEW.sort_order, details =
    json_object('id', NEW.id, 'name', NEW.name, 'slug', NEW.slug, 'family', NEW.family, 'status', NEW.status, 'description', NEW.description,
      'stack', json(NEW.stack), 'color', NEW.color, 'repo_url', NEW.repo_url, 'live_url', NEW.live_url, 'runs_on', NEW.runs_on, 'forge', NEW.forge, 'sort_order', NEW.sort_order,
      'featured', json(CASE NEW.featured WHEN 1 THEN 'true' ELSE 'false' END), 'started_on', CASE WHEN NEW.started_on IS NOT NULL THEN json_object('$date', NEW.started_on) END,
      'logo_url', COALESCE((SELECT '/media/' || key FROM files WHERE id = NEW.logo_id), ''))
  WHERE plugin = 'projects' AND row_id = NEW.id;
END;
CREATE TRIGGER subjects_project_gone AFTER DELETE ON projects
BEGIN DELETE FROM subjects WHERE plugin = 'projects' AND row_id = OLD.id; END;

-- `posts.project_id` is still written, so that the version before this one works. Nothing reads it, and it goes in a later release.
UPDATE posts SET subject_id = project_id WHERE project_id IS NOT NULL;

DROP VIEW post_states;
CREATE VIEW post_states AS
SELECT p.id, p.slug, json_object(
    'title', p.title, 'slug', p.slug, 'kind', p.kind, 'content', p.content, 'mf2', json(p.mf2), 'deleted', json(iif(p.deleted, 'true', 'false')),
    'like_of', p.like_of, 'repost_of', p.repost_of, 'in_reply_to', p.in_reply_to, 'bookmark_of', p.bookmark_of, 'published_on', p.published_on,
    'project', p.subject_id,
    'tags', json((SELECT json_group_array(t.tag ORDER BY t.tag) FROM post_tags x JOIN tags t ON t.id = x.tag_id WHERE x.post_id = p.id)),
    'attachments', json((SELECT json_group_array(json_object('asset_id', a.file_id, 'role', a.role, 'sort_order', a.sort_order) ORDER BY a.sort_order, a.id)
      FROM attachments a WHERE a.owner_type = 'post' AND a.owner_id = p.id))
  ) AS state
FROM posts p;

-- As in 0012, with the subject.
DROP TRIGGER post_written;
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
    project_id = (SELECT id FROM projects WHERE id = NEW.state ->> 'project'),
    subject_id = (SELECT id FROM subjects WHERE id = NEW.state ->> 'project'),
    author_id = COALESCE(author_id, (SELECT site_author_id FROM site))
  WHERE id = NEW.post_id;
  INSERT INTO posts (title, slug, kind, content, mf2, like_of, repost_of, in_reply_to, bookmark_of, published_on, project_id, subject_id, author_id, source, source_id, source_url)
    SELECT NEW.state ->> 'title', NEW.state ->> 'slug', NEW.state ->> 'kind', NEW.state ->> 'content', NEW.state -> 'mf2', NEW.state ->> 'like_of',
      NEW.state ->> 'repost_of', NEW.state ->> 'in_reply_to', NEW.state ->> 'bookmark_of', strftime('%Y-%m-%dT%H:%M:%f+00:00', NEW.state ->> 'published_on'),
      (SELECT id FROM projects WHERE id = NEW.state ->> 'project'), (SELECT id FROM subjects WHERE id = NEW.state ->> 'project'), (SELECT site_author_id FROM site),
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

-- As in 0020.
DROP TRIGGER plugins_post_changed;
CREATE TRIGGER plugins_post_changed AFTER UPDATE OF title, slug, kind, deleted, published_on, subject_id, went_live_at ON posts
WHEN (OLD.published_on IS NOT NULL OR NEW.published_on IS NOT NULL) AND (OLD.title, OLD.slug, OLD.kind, OLD.deleted, OLD.published_on, OLD.subject_id, OLD.went_live_at) IS NOT (NEW.title, NEW.slug, NEW.kind, NEW.deleted, NEW.published_on, NEW.subject_id, NEW.went_live_at)
BEGIN UPDATE plugins SET changes = changes + 1; END;
DROP TRIGGER plugins_project_changed;
CREATE TRIGGER plugins_subject_changed AFTER UPDATE OF is_public ON subjects WHEN OLD.is_public IS NOT NEW.is_public
BEGIN UPDATE plugins SET changes = changes + 1; END;
