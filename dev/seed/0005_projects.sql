-- As in migrations/0026_projects_plugin.sql.
INSERT INTO plugins (name, version) VALUES ('projects', '');
INSERT OR IGNORE INTO collected_posts (source, source_id, post_id) SELECT p.source, p.source_id, p.id FROM posts p JOIN releases r ON r.post_id = p.id;
UPDATE collected_posts SET data = json_set(data, '$.facts', json((
    SELECT json_object('id', r.id, 'tag', r.tag, '__str__', r.tag, 'url', r.url, 'sha', r.sha, 'version', CASE WHEN r.tag GLOB '[vV][0-9]*' THEN substr(r.tag, 2) ELSE r.tag END,
      'prerelease', json(CASE r.prerelease WHEN 1 THEN 'true' ELSE 'false' END), 'released_at', json_object('$date', r.released_at),
      'tagged_at', CASE WHEN r.tagged_at IS NOT NULL THEN json_object('$date', r.tagged_at) END)
   
    FROM releases r WHERE r.post_id = collected_posts.post_id)))
  WHERE post_id IN (SELECT post_id FROM releases WHERE post_id IS NOT NULL);
