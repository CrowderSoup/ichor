import assert from "node:assert";
import test, { beforeEach } from "node:test";
import { forget, isPublicWrite, readAhead } from "../read_ahead.js";

beforeEach(forget);

/** A database that counts trips, and answers with what `answers` has for a statement. */
function pretend(answers) {
	const trips = [];
	const rows = (sql, values) => (typeof answers[sql] === "function" ? answers[sql](...values) : (answers[sql] ?? []));
	const raw = (list) => (list.length ? [Object.keys(list[0]), ...list.map((r) => Object.values(r))] : [[]]);
	const DB = {
		prepare: (sql) => ({
			bind: (...values) => ({
				sql,
				values,
				raw: async () => (trips.push([sql]), raw(rows(sql, values))),
				run: async () => (trips.push([sql]), { meta: { changes: 1 } }),
			}),
		}),
		batch: async (all) => {
			trips.push(all.map((x) => x.sql));
			if (all.some((x) => x.sql === "SELECT broken")) throw new Error("no such column");
			return all.map((x) => ({ results: rows(x.sql, x.values) }));
		},
	};
	return { trips, env: { DB, FILES: {} } };
}
const get = (path) => new Request(`https://example.com${path}`);
async function visit(env, path, statements, who = { page: true, anyone: true }) {
	const it = await readAhead(get(path), env, who);
	const out = [];
	for (const [sql, ...values] of statements) out.push(await it.env.DB.prepare(sql).bind(...values).raw({ columnNames: true }));
	await it.learn();
	return out;
}

test("the second time, a page is one trip and says the same", async () => {
	const { trips, env } = pretend({ "SELECT site": [{ title: "Hi", n: 1 }], "SELECT posts": [{ id: 1 }, { id: 2 }], "SELECT none": [] });
	const page = [["SELECT site"], ["SELECT posts", "article", 5], ["SELECT none"]];
	const first = await visit(env, "/", page);
	assert.equal(trips.length, 3);
	const second = await visit(env, "/", page);
	assert.deepEqual(trips.slice(3), [["SELECT site", "SELECT posts", "SELECT none"]]);
	assert.deepEqual(second, first);
});

test("other values are asked for, and never answered with what was asked ahead", async () => {
	const { trips, env } = pretend({ "SELECT day": (d) => [{ d }] });
	await visit(env, "/", [["SELECT day", "monday"]]);
	const [rows] = await visit(env, "/", [["SELECT day", "tuesday"]]);
	assert.deepEqual(rows, [["d"], ["tuesday"]]);
	assert.equal(trips.length, 3);
});

test("a page nobody has seen uses what others like it asked, with its own address", async () => {
	const { trips, env } = pretend({ "SELECT moved": (p) => [{ p }], "SELECT post": (s) => [{ s }], "SELECT near": (n) => [{ n }], "SELECT card": [{ id: 7 }] });
	const post = (slug, id) => [["SELECT moved", `/blog/post/${slug}/`], ["SELECT post", slug], ["SELECT near", id], ["SELECT card", 7]];
	await visit(env, "/blog/post/one/", post("one", 1));
	await visit(env, "/blog/post/two/", post("two", 2));
	trips.length = 0;
	const out = await visit(env, "/blog/post/three/", post("three", 3));
	assert.deepEqual(trips, [["SELECT moved", "SELECT post", "SELECT card"], ["SELECT near"]]);
	assert.deepEqual(out.map((r) => r[1][0]), ["/blog/post/three/", "three", 3, 7]);
});

test("after a write, nothing old is used", async () => {
	const { trips, env } = pretend({ "SELECT a": [{ a: 1 }], "SELECT b": [{ b: 1 }] });
	await visit(env, "/", [["SELECT a"], ["SELECT b"]]);
	trips.length = 0;
	const it = await readAhead(get("/"), env, { page: true, anyone: true });
	await it.env.DB.prepare("SELECT a").bind().raw();
	await it.env.DB.prepare("UPDATE posts SET title = ?").bind("x").run();
	await it.env.DB.prepare("SELECT b").bind().raw();
	assert.deepEqual(trips.slice(1), [["UPDATE posts SET title = ?"], ["SELECT b"]]);
	assert(it.changed());
});

test("a group of writes is one trip, and only counts when it went well", async () => {
	const { trips, env } = pretend({});
	const group = async (...all) => {
		const it = await readAhead(get("/"), env, { page: false });
		await it.env.DB.batch(all.map((sql) => it.env.DB.prepare(sql).bind(1))).catch(() => {});
		return it.changed();
	};
	assert.equal(await group("SELECT 1", "UPDATE posts SET title = ?"), true);
	assert.deepEqual(trips, [["SELECT 1", "UPDATE posts SET title = ?"]]);
	assert.equal(await group("UPDATE posts SET title = ?", "SELECT broken"), false);
	assert.equal(await group('INSERT INTO "plugin_goals_items" (title) VALUES (?)'), false);
});

test("a batch that fails leaves the page as it was without one", async () => {
	const answers = { "SELECT broken": [{ a: 1 }] };
	const { env } = pretend(answers);
	const first = await visit(env, "/", [["SELECT broken"]]);
	assert.deepEqual(await visit(env, "/", [["SELECT broken"]]), first);
});

test("two columns of one name are never asked ahead", async () => {
	const { trips, env } = pretend({});
	env.DB.prepare = (sql) => ({ bind: () => ({ raw: async () => (trips.push([sql]), [["id", "id"], [1, 2]]) }) });
	await visit(env, "/", [["SELECT twice"]]);
	await visit(env, "/", [["SELECT twice"]]);
	assert.deepEqual(trips, [["SELECT twice"], ["SELECT twice"]]);
});

test("a session is never remembered, nor is what the owner sees used for others", async () => {
	const { trips, env } = pretend({ "SELECT 1 FROM sessions WHERE hash = ?": [{ n: 1 }], "SELECT drafts": [{ id: 1 }] });
	const page = [["SELECT 1 FROM sessions WHERE hash = ?", "secret"], ["SELECT drafts"]];
	await visit(env, "/", page, { page: true, anyone: false });
	trips.length = 0;
	await visit(env, "/", page, { page: true, anyone: false });
	assert.deepEqual(trips, [["SELECT drafts"], ["SELECT 1 FROM sessions WHERE hash = ?"]]);
	trips.length = 0;
	await visit(env, "/", [["SELECT site"]]);
	assert.deepEqual(trips, [["SELECT site"]]);
});

test("a theme's bundle is read once, and other files every time", async () => {
	let n = 0;
	const FILES = { get: async (key) => (n++, { key, etag: "e", size: 2, arrayBuffer: async () => new TextEncoder().encode("{}").buffer }) };
	const key = `themes/bundles/${"a".repeat(64)}.json`;
	for (let i = 0; i < 3; i++) {
		const it = await readAhead(get("/"), { DB: {}, FILES }, {});
		assert.equal(new TextDecoder().decode(await (await it.env.FILES.get(key)).arrayBuffer()), "{}");
	}
	assert.equal(n, 1);
	const it = await readAhead(get("/"), { DB: {}, FILES }, {});
	await it.env.FILES.get("media/a.png");
	await it.env.FILES.get("media/a.png");
	assert.equal(n, 3);
});

test("what could change a public page is told from what can't", () => {
	const yes = ["INSERT INTO post_writes (post_id) VALUES (?)", "UPDATE site SET title = ?, tagline = ?", "DELETE FROM menu_items WHERE id = ?", "INSERT OR IGNORE INTO tags (tag) VALUES (?)", "UPDATE webmentions SET status = ?, next_try_at = NULL WHERE id = ?", "\n  UPDATE posts SET went_live_at = strftime('%Y, SET', 'now') WHERE id = 1 RETURNING id", "INSERT INTO something_new (a) VALUES (1)", "UPDATE plugins SET shown = ?"];
	const no = ['CREATE TABLE "plugin_goals_goals" (id INTEGER)', 'CREATE UNIQUE INDEX "plugin_goals_goals:unique:slug" ON "plugin_goals_goals" ("slug")', 'DELETE FROM "plugin_goals_items" WHERE id = 1', "INSERT INTO visits (path) VALUES (?)", "UPDATE tokens SET last_used_at = ?", "DELETE FROM sessions", "UPDATE webmentions SET tries = tries + 1, next_try_at = strftime('%Y', 'now', '+5 minutes') WHERE id = (SELECT id FROM webmentions LIMIT 1) RETURNING *", "UPDATE social_posts SET next_sync_at = 1\n WHERE id = 2", "SELECT 1", "WITH a AS (SELECT 1) SELECT * FROM a"];
	for (const sql of yes) assert(isPublicWrite(sql), sql);
	for (const sql of no) assert(!isPublicWrite(sql), sql);
});

test("what is made of a theme stays in memory, and never goes to the bucket", async () => {
	const FILES = { get: async () => assert.fail("read"), put: async () => assert.fail("written") };
	const files = async () => (await readAhead(get("/"), { DB: {}, FILES }, {})).env.FILES;
	assert.equal(await (await files()).get("compiled/a/x.html"), null);
	const memory = new Uint8Array([9, 1, 2, 3, 9]);
	await (await files()).put("compiled/a/x.html", memory.subarray(1, 4));
	memory.fill(0);
	assert.deepEqual([...new Uint8Array(await (await (await files()).get("compiled/a/x.html")).arrayBuffer())], [1, 2, 3]);
	for (let i = 0; i < 100; i++) await (await files()).put(`compiled/b/${i}`, memory);
	assert.equal(await (await files()).get("compiled/a/x.html"), null);
});
