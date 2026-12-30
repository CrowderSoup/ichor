// What the goals plugin shows. goals.expected.json is what Ichor said of the same goals when they were a part of it: for each day
// the goals with their id, summary, percent, how many things count, and a hash of all that themes get.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { goals, site } from "./plugin_site.mjs";

const root = join(import.meta.dirname, "..");
const code = readFileSync(join(root, "plugins/goals/plugin.js"), "utf8");
const copying = readFileSync(join(root, "app/plugins/moved.blood"), "utf8").split("fn moved_in(")[1];
/** The statements that put the site's goals into the plugin's tables, as Ichor has them. */
const copy = [...copying.matchAll(/"""([\s\S]*?)"""|^ {8}"((?:DELETE|INSERT).*)",$/gm)].map((m) => m[1] ?? m[2].replaceAll('\\"', '"'));

function empty() {
	const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
	for (const name of readdirSync(join(root, "migrations")).sort()) db.exec(readFileSync(join(root, "migrations", name), "utf8"));
	db.exec("INSERT OR IGNORE INTO site (id) VALUES (1)");
	return db;
}

/** A small generator with a seed, so that what fails once fails again. */
function dice(seed) {
	const next = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
	const upto = (n) => Math.floor(next() * n);
	return { upto, one: (list) => list[upto(list.length)], some: (list) => list.filter(() => next() < 0.4), chance: (p) => next() < p };
}

const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);

const day = (n) => new Date(Date.UTC(2024, 0, 1 + n)).toISOString().slice(0, 10);
const moment = (d) => `${day(d.upto(1100))}T${d.one(["00:00:00.000", "05:59:59.999", "06:00:00.000", "07:00:00.000", "12:34:56.789", "23:59:59.999"])}+00:00`;
const KINDS = ["article", "note", "photo", "release", "activity"];
const SPORTS = ["Run", "TrailRun", "Hike", "Ride"];

function fill(db, d) {
	const run = (sql, ...params) => db.prepare(sql).run(...params);
	// Denver, as the site keeps it, or 5:45 ahead of everyone, or nothing.
	run("UPDATE site SET activity_units = ?, clock_changes = ?", d.one(["metric", "imperial"]), d.one(["[]", "[[0,345]]", "[[0,-420],[1710061200,-360],[1730620800,-420],[1741510800,-360],[1762070400,-420],[1772960400,-360]]"]));
	for (const tag of ["hike", "book"]) run("INSERT INTO tags (tag) VALUES (?)", tag);
	run("INSERT INTO subjects (id, plugin, row_id, name, slug, is_public) VALUES (1, 'projects', 1, 'Open', 'open', 1), (2, 'projects', 2, 'Closed', 'closed', 0)");
	const count = d.one([0, 5, 60, 700]);
	for (let id = 1; id <= count; id++) {
		run("INSERT INTO posts (id, title, slug, kind, content, deleted, published_on, subject_id) VALUES (?, ?, ?, ?, '', ?, ?, ?)", id, d.one(["", `Post ${id} "é" <b>`]), `post-${id}`, d.one(KINDS), d.chance(0.1) ? 1 : 0, d.chance(0.1) ? null : moment(d), d.one([null, null, 1, 2]));
		for (const tag of d.some([1, 2])) run("INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?)", id, tag);
		if (d.chance(0.5))
			run("INSERT INTO activities (post_id, strava_id, activity_type, started_at, distance_m, moving_time_s, elevation_m, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, '')", id, `s${id}`, d.one(SPORTS), d.chance(0.1) ? null : moment(d), d.one([null, 0, 10250, 5000, 21097.5, d.upto(5e6) / 100]), d.one([null, 0, 3599, 3600, d.upto(40000)]), d.one([null, 0, 0.5, 2.5, d.upto(300000) / 100]));
	}
	for (let id = 1; id <= 12; id++) {
		const mode = d.one(["linked_posts", "post_kinds", "items", "strava_best"]);
		const from = d.upto(1000);
		const dates = d.chance(0.6) ? [d.one([2024, 2025, 2026, 2027]), null, null] : [null, day(from), day(from + d.upto(300))];
		const target = mode === "strava_best" ? d.one([5000, 21097.5, 10250, 3600, 7325, 0.25]) : d.one([1, 3, 12, 40, 1200, 2.5, 0.125, 1234567.891]);
		run("INSERT INTO goals (id, title, slug, note, mode, target, unit, year, starts_on, ends_on, tag_id, kinds, metric, activity_types, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, d.one(["books", "Books", "hikes", `Goal ${id}`]), `goal-${id}`, d.one(["", "Slowly & <i>well</i>"]), mode, target, d.one(["", "books"]), ...dates, d.one([null, 1, 2]), JSON.stringify(d.some(KINDS)), mode === "strava_best" ? d.one(["distance", "moving_time", "elevation"]) : "", JSON.stringify(d.some(SPORTS)), d.upto(3), d.chance(0.85) ? 1 : 0);
		if (mode === "items") for (let i = d.one([0, 2, 12, 620]); i > 0; i--) run("INSERT INTO goal_items (goal_id, title, creator, date, url) VALUES (?, ?, ?, ?, ?)", id, `Thing ${i}`, d.one(["", "Someone"]), d.chance(0.2) ? null : day(d.upto(1100)), d.one(["", "https://a.example/x?y=1&z"]));
		if (mode === "linked_posts") for (let post = 1; post <= Math.min(count, 40); post++) if (d.chance(0.3)) for (const declined of d.one([[0], [1], [0, 1]])) run("INSERT INTO goal_posts (goal_id, post_id, declined) VALUES (?, ?, ?)", id, post, declined);
	}
}

test("it says what Ichor did of any goals, on any day", async () => {
	assert.equal(copy.length, 5);
	const expected = JSON.parse(readFileSync(join(root, "dev/goals.expected.json"), "utf8"));
	assert.equal(Object.keys(expected).length, 60);
	for (const [seed, days] of Object.entries(expected)) {
		const at = site(empty());
		fill(at.db, dice(seed * 7919));
		await at.make();
		for (const sql of copy) at.db.exec(sql);
		for (const [now, said] of Object.entries(days)) {
			at.now = now;
			const { goals: shown } = await at.does({ plugin: goals, show: code });
			assert.deepEqual(shown.map((g) => [g.goal.id, g.summary, g.raw_percent, g.items.length, createHash("sha256").update(JSON.stringify(sorted(g))).digest("hex").slice(0, 12)]), said, `seed ${seed}, ${now}`);
		}
		at.stop();
	}
});

test("a plugin only sees what everyone does, and only gives what a page can have", async () => {
	const at = site(empty());
	at.db.exec(`INSERT INTO subjects (id, plugin, row_id, name, slug, is_public) VALUES (2, 'projects', 2, 'Closed', 'closed', 0);
		INSERT INTO posts (id, title, slug, kind, content, deleted, published_on, subject_id) VALUES (1, 'Seen', 'seen', 'note', 'x', 0, '2026-01-02T03:00:00.000+00:00', NULL), (2, 'Draft', 'draft', 'note', 'x', 0, NULL, NULL),
			(3, 'Later', 'later', 'note', 'x', 0, '2199-01-01T00:00:00.000+00:00', NULL), (4, 'Gone', 'gone', 'note', 'x', 1, '2026-01-01T00:00:00.000+00:00', NULL), (5, 'Closed 1.0', 'closed-1', 'release', 'x', 0, '2026-01-01T00:00:00.000+00:00', 2)`);
	assert.deepEqual(await at.run("return posts({ ids: [1, 2, 3, 4, 5] })"), [{ id: 1, title: "Seen", name: "Seen", url: "/blog/post/seen/", kind: "note", at: "2026-01-02T03:00:00.000+00:00", day: "2026-01-02", tags: [] }]);
	assert.deepEqual(await at.run("return posts({ kinds: [] })"), []);
	for (const [ask, why] of [
		["posts({ drafts: true })", /posts has no `drafts`/],
		["posts({ from: 'yesterday' })", /`from` has to be a day/],
		["posts({ kinds: 'note' })", /`kinds` has to be a list/],
		["activities({ order: 'a.id; --' })", /order of -at/],
	])
		assert.match(await at.run(`return ${ask}`), why);
	assert.match(await at.run("return posts()", { ...goals, reads: [] }), /doesn't say in its plugin\.json that it reads posts/);
	await at.make();
	for (const [shown, why] of [
		["{ goals: [{ note: { $safe: '<script>' } }] }", /can't give a page HTML/],
		["{ goals: [{ items: [{ url: 'javascript:alert(1)' }] }] }", /isn't an address/],
		["{ goals: [{ photoUrl: '//evil.example/x' }] }", /isn't an address/],
		["{ goals: [{ url: { $plain: 'javascript:alert(1)' } }] }", /one address, as text/],
		["{ goals: { $posts: { about: [1], where: '1=1' } } }", /has no `where`/],
		["{ pages: {} }", /has no `pages`/],
		["{ posts: [] }", /has no `posts`/],
		["'x'", /has to be an object/],
		["missing('Nothing')", /^Nothing$/],
	])
		assert.match(await at.does({ plugin: goals, show: `const show = () => (${shown})` }), why);
	at.stop();
});
