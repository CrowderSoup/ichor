-- Projects are a plugin from here on. It copies them into its own tables when it is made ready, with the same ids (app/plugins/moved.blood).
-- The old tables stay for one release, and nothing writes them any more.
DROP TRIGGER subjects_project_new;
DROP TRIGGER subjects_project_changed;
DROP TRIGGER subjects_project_gone;
-- Not decided yet: it was a part of Ichor until now, so it starts as on. What it may have shown already stays up until it is ready.
INSERT INTO plugins (name, version) SELECT 'projects', '' WHERE EXISTS (SELECT 1 FROM projects) ON CONFLICT (name) DO UPDATE SET is_on = NULL;

-- What themes get to know of a project, until the plugin says it in full.
UPDATE subjects SET details = json_set(details, '$.__str__', name, '$.get_absolute_url', path, '$.get_status_display', upper(substr(details ->> 'status', 1, 1)) || substr(details ->> 'status', 2),
  '$.get_forge_display', CASE details ->> 'forge' WHEN 'github' THEN 'GitHub' WHEN 'forgejo' THEN 'Forgejo' ELSE '' END) WHERE plugin = 'projects';

-- A release's post says itself which version it is about, and when.
UPDATE collected_posts SET data = json_set(data, '$.facts', json((
    SELECT json_object('id', r.id, 'tag', r.tag, '__str__', r.tag, 'url', r.url, 'sha', r.sha, 'version', CASE WHEN r.tag GLOB '[vV][0-9]*' THEN substr(r.tag, 2) ELSE r.tag END,
      'prerelease', json(CASE r.prerelease WHEN 1 THEN 'true' ELSE 'false' END), 'released_at', json_object('$date', r.released_at),
      'tagged_at', CASE WHEN r.tagged_at IS NOT NULL THEN json_object('$date', r.tagged_at) END)
    FROM releases r WHERE r.post_id = collected_posts.post_id)))
  WHERE post_id IN (SELECT post_id FROM releases WHERE post_id IS NOT NULL);

-- What went wrong is noted by other names now.
UPDATE collector_states SET name = CASE name WHEN 'forge-digests' THEN 'projects-digests' WHEN 'forge-history' THEN 'projects-history' WHEN 'github-webhook' THEN 'projects-github' ELSE 'projects-forgejo' END
  WHERE name IN ('github-webhook', 'forgejo-webhook', 'forge-history', 'forge-digests');
DELETE FROM jobs WHERE kind IN ('forge-event', 'forge-digests');
UPDATE jobs SET kind = 'plugin', key = 'projects/history/' || key, data = json_object('name', 'history', 'key', CAST(key AS INTEGER)), progress = '{}', tries = 0 WHERE kind = 'forge-history';
