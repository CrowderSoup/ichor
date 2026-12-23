-- Changing posts. A change is one INSERT into post_writes, whose trigger does all of it or, if any
-- part fails, none: D1 has no transactions that a Worker can hold open.

-- A post as it was just before a change, so that the change can be undone. A new post has no snapshot.
CREATE TABLE post_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, created_at TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'status', 'delete', 'undelete', 'revert')), summary TEXT NOT NULL DEFAULT '',
  snapshot TEXT, source TEXT NOT NULL, token_id INTEGER REFERENCES tokens(id) ON DELETE SET NULL, client_id TEXT NOT NULL DEFAULT ''
);
CREATE INDEX post_revisions_post ON post_revisions (post_id, id DESC);

-- A post with its tags and photos, as one piece of JSON.
CREATE VIEW post_states AS
SELECT p.id, p.slug, json_object(
    'title', p.title, 'slug', p.slug, 'kind', p.kind, 'content', p.content, 'mf2', json(p.mf2), 'deleted', json(iif(p.deleted, 'true', 'false')),
    'like_of', p.like_of, 'repost_of', p.repost_of, 'in_reply_to', p.in_reply_to, 'bookmark_of', p.bookmark_of, 'published_on', p.published_on,
    'project', p.project_id,
    'tags', json((SELECT json_group_array(t.tag ORDER BY t.tag) FROM post_tags x JOIN tags t ON t.id = x.tag_id WHERE x.post_id = p.id)),
    'attachments', json((SELECT json_group_array(json_object('asset_id', a.file_id, 'role', a.role, 'sort_order', a.sort_order) ORDER BY a.sort_order, a.id)
      FROM attachments a WHERE a.owner_type = 'post' AND a.owner_id = p.id))
  ) AS state
FROM posts p;

CREATE VIEW post_writes AS
SELECT NULL AS post_id, NULL AS state, NULL AS action, NULL AS summary, NULL AS source, NULL AS token_id, NULL AS client_id WHERE 0;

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
    author_id = COALESCE(author_id, (SELECT site_author_id FROM site))
  WHERE id = NEW.post_id;
  INSERT INTO posts (title, slug, kind, content, mf2, like_of, repost_of, in_reply_to, bookmark_of, published_on, project_id, author_id)
    SELECT NEW.state ->> 'title', NEW.state ->> 'slug', NEW.state ->> 'kind', NEW.state ->> 'content', NEW.state -> 'mf2', NEW.state ->> 'like_of',
      NEW.state ->> 'repost_of', NEW.state ->> 'in_reply_to', NEW.state ->> 'bookmark_of', strftime('%Y-%m-%dT%H:%M:%f+00:00', NEW.state ->> 'published_on'),
      (SELECT id FROM projects WHERE id = NEW.state ->> 'project'), (SELECT site_author_id FROM site)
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
END;
