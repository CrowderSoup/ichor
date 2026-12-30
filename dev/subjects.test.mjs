// What posts are about (migrations/0023_subjects.sql), on a real SQLite.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const migrations = readdirSync(join(root, "migrations")).sort();
const DETAILS = /const PROJECT: str = """([\s\S]*?)"""/.exec(readFileSync(join(root, "app/site/posts.blood"), "utf8"))[1].replaceAll("$$", "$");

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
	for (const name of migrations.slice(at)) db.exec(readFileSync(join(root, "migrations", name), "utf8"));
	const all = (sql, ...params) => db.prepare(sql).all(...params).map((r) => ({ ...r }));
	const about = () => Object.fromEntries(all("SELECT slug, subject_id FROM posts").map((r) => [r.slug, r.subject_id]));
	const same = () => assert.deepEqual(
		all("SELECT id, plugin, row_id, name, slug, path, is_public, place, details FROM subjects ORDER BY id"),
		all(`SELECT pr.id, 'projects' AS plugin, pr.id AS row_id, pr.name, pr.slug, '/projects/' || pr.slug || '/' AS path, pr.is_public, pr.sort_order AS place, ${DETAILS} AS details FROM projects pr ORDER BY pr.id`),
	);
	return { db, all, about, same, state };
}

test("projects that are there become subjects, and posts keep theirs", () => {
	const at = moved();
	at.same();
	assert.equal(at.all("SELECT * FROM subjects").length, 2);
	assert.deepEqual(at.about(), { one: 3, two: null });
	assert.equal(JSON.parse(at.all("SELECT details FROM subjects WHERE id = 3")[0].details).logo_url, "/media/logo.png");
});

test("they keep up with projects", () => {
	const at = moved();
	at.db.exec("INSERT INTO projects (name, slug) VALUES ('New', 'new'); UPDATE projects SET name = 'Pot', slug = 'pot', is_public = 0, sort_order = 7 WHERE id = 3; UPDATE projects SET is_public = 1, family = 'games' WHERE id = 9");
	at.same();
	at.db.exec("DELETE FROM files WHERE id = 5");
	at.same();
	assert.equal(JSON.parse(at.all("SELECT details FROM subjects WHERE id = 3")[0].details).logo_url, "");
	at.db.exec("DELETE FROM projects WHERE id = 3");
	at.same();
	assert.deepEqual(at.about(), { one: null, two: null });
});

test("what a post is about is changed, remembered and put back", () => {
	const at = moved();
	const id = at.all("SELECT id FROM posts WHERE slug = 'two'")[0].id;
	const write = at.db.prepare("INSERT INTO post_writes (post_id, state, action, summary, source, client_id) VALUES (?, ?, 'update', '', 'admin', '')");
	write.run(id, at.state("two", 9));
	assert.deepEqual(at.about(), { one: 3, two: 9 });
	// The version before this one reads the old column.
	assert.deepEqual(at.all("SELECT project_id FROM posts ORDER BY id"), [{ project_id: 3 }, { project_id: 9 }]);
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
	const changes = () => at.all("SELECT changes FROM plugins")[0].changes;
	at.db.exec("UPDATE projects SET name = 'Other' WHERE id = 3");
	const before = changes();
	at.db.exec("UPDATE projects SET is_public = 0 WHERE id = 3");
	assert.equal(changes(), before + 1);
	at.db.exec("UPDATE posts SET subject_id = 9 WHERE slug = 'one'");
	assert.equal(changes(), before + 2);
});
