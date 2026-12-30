// What posts are about (migrations/0023_subjects.sql), and projects becoming a plugin (0026), on a real SQLite.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const migrations = readdirSync(join(root, "migrations")).sort();

/** A database from before, with something in it, and then the migration. */
function moved(fill) {
	const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
	const at = migrations.indexOf("0023_subjects.sql");
	for (const name of migrations.slice(0, at)) db.exec(readFileSync(join(root, "migrations", name), "utf8"));
	db.exec(`INSERT INTO files (id, key, kind, created_at) VALUES (5, 'logo.png', 'image', '2026-01-01');
		INSERT INTO projects (id, name, slug, is_public, description, stack, color, logo_id, started_on, sort_order, featured) VALUES (3, 'Kettle', 'kettle', 1, 'It "boils"', '["iron"]', '#d56b30', 5, '2026-01-02', 4, 1), (9, 'Attic', 'attic', 0, '', '[]', '', NULL, NULL, 0, 0);`);
	const project = db.prepare("INSERT INTO post_writes (state, action, summary, source, client_id) VALUES (?, 'create', '', 'admin', '')");
	const state = (slug, about) => JSON.stringify({ title: slug, slug, kind: "note", content: "x", mf2: {}, deleted: 0, like_of: "", repost_of: "", in_reply_to: "", bookmark_of: "", published_on: "2026-01-01T00:00:00Z", project: about, tags: [], attachments: [] });
	project.run(state("one", 3));
	project.run(state("two", null));
	project.run(state("three", 3));
	db.exec(`INSERT INTO releases (project_id, tag, sha, released_at, prerelease, url, post_id) VALUES (3, 'v1.2-rc1', 'abc', '2026-01-03T00:00:00Z', 1, 'https://a.example/', 3);
		INSERT INTO collected_posts (source, source_id, post_id, data) VALUES ('github', '7:v1.2-rc1', 3, '{"projects":[3]}');
		INSERT INTO collector_states (name, last_success_at) VALUES ('forge-digests', '2026-01-01'); INSERT INTO jobs (kind, key, next_try_at) VALUES ('forge-history', '3', '2026-01-01');`);
	for (const name of migrations.slice(at)) db.exec(readFileSync(join(root, "migrations", name), "utf8"));
	const all = (sql, ...params) => db.prepare(sql).all(...params).map((r) => ({ ...r }));
	const about = () => Object.fromEntries(all("SELECT slug, subject_id FROM posts").map((r) => [r.slug, r.subject_id]));
	return { db, all, about, state };
}

test("projects that are there become subjects, and posts keep theirs", () => {
	const at = moved();
	assert.deepEqual(at.all("SELECT id, plugin, row_id, name, slug, path, is_public, place FROM subjects ORDER BY id"), [
		{ id: 3, plugin: "projects", row_id: 3, name: "Kettle", slug: "kettle", path: "/projects/kettle/", is_public: 1, place: 4 },
		{ id: 9, plugin: "projects", row_id: 9, name: "Attic", slug: "attic", path: "/projects/attic/", is_public: 0, place: 0 },
	]);
	assert.deepEqual(at.about(), { one: 3, two: null, three: 3 });
	const { logo_url, stack, __str__, get_absolute_url } = JSON.parse(at.all("SELECT details FROM subjects WHERE id = 3")[0].details);
	assert.deepEqual([logo_url, stack, __str__, get_absolute_url], ["/media/logo.png", ["iron"], "Kettle", "/projects/kettle/"]);
});

test("projects become a plugin", () => {
	const at = moved();
	assert.deepEqual(at.all("SELECT version, is_on FROM plugins WHERE name = 'projects'"), [{ version: "", is_on: null }]);
	const { projects, facts } = JSON.parse(at.all("SELECT data FROM collected_posts")[0].data);
	assert.deepEqual([projects, facts.tag, facts.version, facts.prerelease, facts.released_at], [[3], "v1.2-rc1", "1.2-rc1", true, { $date: "2026-01-03T00:00:00Z" }]);
	assert.deepEqual(at.all("SELECT name FROM collector_states WHERE name LIKE '%digests'"), [{ name: "projects-digests" }]);
	assert.deepEqual(at.all("SELECT kind, key, data FROM jobs"), [{ kind: "plugin", key: "projects/history/3", data: '{"name":"history","key":3}' }]);
	// The old table is only there to go back to.
	at.db.exec("UPDATE projects SET name = 'Pot' WHERE id = 3; DELETE FROM projects WHERE id = 9");
	assert.deepEqual(at.all("SELECT name FROM subjects ORDER BY id"), [{ name: "Kettle" }, { name: "Attic" }]);
});

test("what a post is about is changed, remembered and put back", () => {
	const at = moved();
	const id = at.all("SELECT id FROM posts WHERE slug = 'two'")[0].id;
	const write = at.db.prepare("INSERT INTO post_writes (post_id, state, action, summary, source, client_id) VALUES (?, ?, 'update', '', 'admin', '')");
	write.run(id, at.state("two", 9));
	assert.deepEqual(at.about(), { one: 3, two: 9, three: 3 });
	// The version before this one reads the old column.
	assert.deepEqual(at.all("SELECT project_id FROM posts ORDER BY id"), [{ project_id: 3 }, { project_id: 9 }, { project_id: 3 }]);
	assert.equal(JSON.parse(at.all("SELECT state FROM post_states WHERE slug = 'two'")[0].state).project, 9);
	const was = at.all("SELECT snapshot FROM post_revisions WHERE post_id = ? AND snapshot IS NOT NULL", id)[0].snapshot;
	write.run(id, was);
	assert.equal(at.about().two, null);
	write.run(id, at.state("two", 1234));
	assert.equal(at.about().two, null);
});

test("a plugin's answer is asked again when what a post is about turns private", () => {
	const at = moved();
	at.db.exec("INSERT INTO plugins (name, version, is_on) VALUES ('goals', '1', 1)");
	const changes = () => at.all("SELECT changes FROM plugins WHERE name = 'goals'")[0].changes;
	at.db.exec("UPDATE subjects SET name = 'Other' WHERE id = 3");
	const before = changes();
	at.db.exec("UPDATE subjects SET is_public = 0 WHERE id = 3");
	assert.equal(changes(), before + 1);
	at.db.exec("UPDATE posts SET subject_id = 9 WHERE slug = 'one'");
	assert.equal(changes(), before + 2);
});
