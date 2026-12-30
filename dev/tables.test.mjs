// A plugin's tables (app/plugins/tables.blood), on a real SQLite.
import assert from "node:assert/strict";
import { test } from "node:test";
import { goals, site } from "./plugin_site.mjs";

const plain = (tables) => ({ name: "plain", tables });
const goal = (more) => ({ title: "12 books", slug: "12-books", mode: "items", target: 12, active: true, ...more });

test("tables are made once, with what they need", async () => {
	const at = site();
	assert(Number(await at.make()) >= 3);
	assert.equal(await at.make(), 0);
	assert.deepEqual(at.all("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'plugin%' ORDER BY 1").map((r) => r.name), ["plugin_goals_goals:unique:slug", "plugin_goals_items:index:goal", "plugin_goals_picks:index:goal", "plugin_goals_picks:index:post"]);
});

test("a new version adds, and changes nothing that is there", async () => {
	const at = site();
	await at.make(plain({ a: { x: "text" } }));
	assert.equal(await at.write({ add: { a: [{ x: "old" }] } }, plain({ a: { x: "text" } })), "done");
	const next = plain({ a: { x: "text", n: { type: "integer", index: true }, day: "day?", up: { to: "a?" } }, b: { a: { to: "a" }, data: "json" } });
	assert.equal(await at.make(next), 7);
	assert.deepEqual(await at.run("return rows('a')", next), [{ id: 1, revision: 1, x: "old", n: 0, day: null, up: null }]);
	// The one before still works, and what it doesn't know stays.
	assert.equal(await at.make(plain({ a: { x: "text" } })), 0);
	assert.match(await at.make(plain({ a: { x: "integer" } })), /a\.x can't become something else/);
	assert.match(await at.make(plain({ a: { x: "text?" } })), /can't become something else/);
	assert.match(await at.make(plain({ a: { x: "text", at: "time" } })), /a\.at is new.*Add a \?/);
	assert.equal(at.all("SELECT * FROM plugin_plain_a").length, 1);
});

test("what plugin.json can't say", async () => {
	const at = site();
	for (const [tables, why] of [
		[{ "a b": { x: "text" } }, /can't be a table's name/],
		[{ a: { 'x" TEXT); DROP TABLE posts; --': "text" } }, /can't be a column's name/],
		[{ a: { id: "text" } }, /can't be a column's name/],
		[{ a: { x: "varchar" } }, /isn't a type/],
		[{ a: { b: { to: "b" } }, b: { x: "text" } }, /isn't a table above it/],
		[{ a: { b: { to: "site.tokens" } } }, /isn't a table above it/],
		[{ a: { x: "text", unique: [["y"]] } }, /has no y/],
		[{ a: {} }, /1 to 40 columns/],
	])
		assert.match(await at.make(plain(tables)), why);
	assert.match(await at.make({ name: "a_b", tables: {} }), /name is lowercase/);
	assert.equal(at.all("SELECT 1 FROM sqlite_master WHERE name LIKE 'plugin_plain%'").length, 0);
});

test("a goal and its first items go in together, and come back as they were", async () => {
	const at = site();
	await at.make();
	const options = { kinds: ["article"], $safe: "<b>", n: 1.5 };
	assert.equal(await at.write({ add: { items: [{ goal: "new", title: "Piranesi", day: "2026-03-02" }, { goal: "new", title: "It's \"é\" ☂\n" }], goals: [goal({ as: "new", target: 21097.5, options })], picks: [{ goal: "new", post: 2, counts: false }] } }), "done");
	assert.deepEqual(await at.run("return row('goals', 1)"), { id: 1, revision: 1, title: "12 books", slug: "12-books", note: "", mode: "items", target: 21097.5, unit: "", year: null, starts: null, ends: null, tag: "", options, place: 0, active: true });
	assert.deepEqual(await at.run("return (await rows('items', { order: 'title' })).map((x) => [x.id, x.goal, x.title, x.creator, x.day])"), [[2, 1, "It's \"é\" ☂\n", "", null], [1, 1, "Piranesi", "", "2026-03-02"]]);
	assert.deepEqual(await at.run("return (await rows('picks'))[0].counts"), false);
	assert.equal(await at.run("return row('goals', 9)"), null);
	// With its post, a pick goes. With its goal, everything does.
	at.db.exec("DELETE FROM posts WHERE id = 2");
	assert.equal(await at.run("return total('picks')"), 0);
	assert.equal(await at.write({ remove: { goals: [1] } }), "done");
	assert.equal(await at.run("return total('items')"), 0);
});

test("an id is never used again", async () => {
	const at = site();
	await at.make();
	await at.write({ add: { goals: [goal()] } });
	await at.write({ remove: { goals: [1] } });
	await at.write({ add: { goals: [goal()] } });
	assert.deepEqual(await at.run("return (await rows('goals')).map((x) => x.id)"), [2]);
});

test("a change keeps what it doesn't name, and all of it happens or none", async () => {
	const at = site();
	await at.make();
	await at.write({ add: { goals: [goal({ note: "slowly", year: 2026 }), goal({ slug: "other" })] } });
	assert.equal(await at.write({ change: { goals: [{ id: 1, revision: 1, title: "13 books", year: null }, { id: 2, revision: 1, target: 0.1 }] } }), "done");
	assert.deepEqual(await at.run("return (await rows('goals')).map((x) => [x.title, x.note, x.year, x.target, x.revision, x.active])"), [["13 books", "slowly", null, 12, 2, true], ["12 books", "", null, 0.1, 2, true]]);
	// Read before the change above.
	assert.equal(await at.write({ change: { goals: [{ id: 1, revision: 1, title: "x" }] }, add: { items: [{ goal: 1, title: "y" }] } }), "stale");
	assert.equal(await at.write({ change: { goals: [{ id: 1, revision: 2, slug: "other" }] }, add: { items: [{ goal: 1, title: "y" }] } }), "refused: There is one with the same goals.slug already.");
	assert.equal(await at.write({ add: { items: [{ goal: 1, title: "y" }, { goal: 77, title: "z" }] } }), "refused: It refers to something that doesn't exist, such as a file that was deleted.");
	assert.equal(await at.run("return total('items')"), 0);
	// Two at once: both would have had id 1.
	at.before = () => at.db.exec("INSERT INTO plugin_goals_items (goal, title) VALUES (1, 'theirs')");
	assert.equal(await at.write({ add: { items: [{ goal: 1, title: "mine" }] } }), "stale");
	assert.equal(await at.write({ add: { items: [{ goal: 1, title: "mine" }] } }), "done");
	assert.deepEqual(await at.run("return (await rows('items')).map((x) => x.title)"), ["theirs", "mine"]);
	assert.equal(await at.write({}), "done");
});

test("everything can be undone", async () => {
	const at = site();
	await at.make();
	const all = () => at.all("SELECT * FROM plugin_goals_goals").concat(at.all("SELECT * FROM plugin_goals_items"), at.all("SELECT * FROM plugin_goals_picks"));
	const same = (a, b) => assert.deepEqual(a.map(({ revision, ...x }) => x), b.map(({ revision, ...x }) => x));
	await at.write({ add: { goals: [goal({ as: "a", options: { kinds: ["note"] }, target: 0.1 }), goal({ slug: "b" })], items: [{ goal: "a", title: "It's" }, { goal: "a", title: "two", day: "2026-01-02" }], picks: [{ goal: "a", post: 1, counts: true }] } });
	const start = all();
	// Something new, a change, and both with something that goes.
	for (const write of [
		{ add: { items: [{ goal: 1, title: "three" }] } },
		{ change: { goals: [{ id: 1, revision: 1, title: "x", options: null, year: 2026 }] } },
		{ remove: { goals: [1] } },
		{ remove: { goals: [1, 2], items: [1] } },
		{ add: { goals: [goal({ as: "c", slug: "c" })], items: [{ goal: "c", title: "x" }] }, remove: { items: [2] } },
	]) {
		for (const x of write.change?.goals ?? []) x.revision = at.all("SELECT revision FROM plugin_goals_goals WHERE id = 1")[0].revision;
		assert.equal(await at.write(write), "done");
		assert.notDeepEqual(all(), start);
		assert.equal(await at.undo(), "done", JSON.stringify(write));
		same(all(), start);
	}
	await at.write({ add: { goals: [goal({ as: "d", slug: "d" })], items: [{ goal: "d", title: "x" }] } });
	assert.equal(await at.undo(), "done");
	same(all(), start);
	assert.match(await at.does({ plugin: goals, undo: "nothing" }), /can't be undone anymore/);
});

test("what was changed again stays", async () => {
	const at = site();
	await at.make();
	await at.write({ add: { goals: [goal()] } });
	at.db.exec("UPDATE plugin_goals_goals SET title = 'mine', revision = 2");
	assert.match(await at.undo(), /changed since/);
	at.db.exec("DELETE FROM plugin_undo");
	await at.write({ add: { picks: [{ goal: 1, post: 3 }] } });
	at.db.exec("DELETE FROM plugin_undo");
	await at.write({ remove: { picks: [1] } });
	// Its post is gone for good, so it has nothing to come back to.
	at.db.exec("DELETE FROM posts WHERE id = 3");
	assert.match(await at.undo(), /can't be undone/);
	assert.equal(at.all("SELECT title FROM plugin_goals_goals")[0].title, "mine");
});

test("undoing brings back what let go, and rows of one table that refer to each other", async () => {
	const tree = plain({ a: { x: "text", up: { to: "a?" }, of: { to: "a?" } }, b: { a: { to: "a?" }, n: "integer" } });
	const at = site();
	await at.make(tree);
	await at.write({ add: { a: [{ as: "one", x: "1" }, { as: "two", x: "2", up: "one" }], b: [{ a: "one", n: 5 }, { a: "two" }] } }, tree);
	const all = () => at.all("SELECT id, x, up FROM plugin_plain_a").concat(at.all("SELECT id, a, n FROM plugin_plain_b"));
	const start = all();
	assert.equal(await at.write({ remove: { a: [1] } }, tree), "done");
	assert.deepEqual(all(), [{ id: 2, x: "2", up: null }, { id: 1, a: null, n: 5 }, { id: 2, a: 2, n: 0 }]);
	assert.equal(await at.undo(tree), "done");
	assert.deepEqual(all(), start);
});

test("what doesn't fit is refused, and says why", async () => {
	const at = site();
	await at.make();
	await at.write({ add: { goals: [goal()] } });
	for (const [write, why] of [
		[{ add: { goals: [goal({ target: "12" })] } }, 'goals.target has to be a number, not "12".'],
		[{ add: { goals: [goal({ year: 2026.5 })] } }, "goals.year has to be a whole number, not 2026.5."],
		[{ add: { goals: [goal({ active: 1 })] } }, "goals.active has to be true or false, not 1."],
		[{ add: { goals: [goal({ starts: "2026-02-30" })] } }, 'goals.starts has to be a day, like 2026-12-31, not "2026-02-30".'],
		[{ add: { goals: [goal({ title: null })] } }, "goals.title can't be empty."],
		[{ add: { goals: [goal({ titel: "x" })] } }, "goals has no titel."],
		[{ add: { items: [{ title: "x" }] } }, "items.goal is needed."],
		[{ add: { items: [{ goal: "nobody", title: "x" }] } }, 'items.goal: no new row is called "nobody".'],
		[{ change: { goals: [{ id: 1, title: "x" }] } }, "A changed row of goals needs the id and revision that it was read with."],
		[{ change: { goals: [{ id: 1, revision: 1 }, { id: 1, revision: 1 }] } }, "Row 1 of goals is changed twice."],
		[{ add: { tokens: [{}] } }, "`add` has no `tokens`. There are goals, items, picks."],
		[{ save: [] }, "What changes has no `save`. There are add, change, remove."],
		[{ remove: { items: Array(1001).fill(1) } }, "That is 1001 rows at once. 1000 is the most."],
		[{ add: { goals: [goal({ note: "x".repeat(200001) })] } }, "goals.note is too long."],
	])
		assert.equal(await at.write(write), `refused: ${why}`);
	assert.equal(await at.run("return total('goals')"), 1);
});

test("rows are found, sorted and counted by the database", async () => {
	const commits = plain({ repos: { name: "text" }, commits: { repo: { to: "repos" }, at: "time", day: "day?", lines: "integer", weight: "number", data: "json", index: [["repo", "at"]] } });
	const at = site();
	await at.make(commits);
	const run = (code) => at.run(code, commits);
	const all = Array.from({ length: 900 }, (_, i) => ({ repo: i % 3 ? "a" : "b", at: new Date(Date.UTC(2026, 0, 1 + (i % 100))).toISOString(), day: i % 7 ? `2026-01-0${i % 7}` : null, lines: i, weight: i / 8 }));
	assert.equal(await at.write({ add: { repos: [{ as: "a", name: "A" }, { as: "b", name: "B" }], commits: all } }, commits), "done");
	assert.equal(await run("return total('commits', { where: { repo: 1 } })"), 600);
	assert.equal(await run("return total('commits', { where: { at: { from: '2026-01-02T01:00:00+01:00', before: '2026-01-04T00:00:00Z' } } })"), 18);
	assert.equal(await run("return total('commits', { where: { lines: { from: 10, to: 12 } } })"), 3);
	assert.equal(await run("return total('commits', { where: { day: null } })"), 129);
	assert.deepEqual(await run("return total('commits', { by: 'repo', sum: 'lines' })"), [{ by: 1, total: 270000 }, { by: 2, total: 134550 }]);
	assert.equal(await run("return total('commits', { where: { id: [] }, sum: 'lines' })"), 0);
	assert.deepEqual(await run("return (await rows('commits', { where: { id: [3, 1, 9999] } })).map((x) => x.weight)"), [0, 0.25]);
	assert.deepEqual(await run("return (await rows('commits', { where: { id: 1 } }))[0].at"), "2026-01-01T00:00:00.000+00:00");
	// Page by page there is every row once, in the same order, also around the ones without a day.
	for (const order of ["'at'", "'-at'", "'day'", "'-day'", "['-day', 'lines']", "['weight', '-id']", "undefined"]) {
		const [paged, whole] = await run(`
			const paged = []; let after;
			do { const some = await rows('commits', { order: ${order}, limit: 170, after }); paged.push(...some.map((x) => x.id)); after = some.at(-1) } while (after);
			const first = await rows('commits', { order: ${order} });
			return [paged, first.map((x) => x.id)]`);
		assert.equal(new Set(paged).size, 900, order);
		assert.deepEqual(paged.slice(0, 500), whole, order);
	}
	// An index answers this, however many there are.
	const asked = at.sql.length;
	await run("return rows('commits', { where: { repo: 1 }, order: '-at', limit: 5 })");
	const how = at.db.prepare(`EXPLAIN QUERY PLAN ${at.sql[asked]}`).all(1, 5).map((r) => r.detail).join("; ");
	assert.match(how, /USING INDEX plugin_plain_commits:index:repo,at/);
	assert.doesNotMatch(how, /SCAN/);
});

test("what can't be asked says why", async () => {
	const at = site();
	await at.make();
	for (const [code, why] of [
		["rows('tokens')", 'The goals plugin has no table "tokens".'],
		["rows('goals', { where: { '1=1; --': 1 } })", "goals has no 1=1; --."],
		["rows('goals', { order: 'title DESC' })", "goals has no title DESC."],
		["rows('goals', { limt: 1 })", "rows has no `limt`. There are table, where, order, limit, after."],
		["rows('goals', { limit: 501 })", "`limit` is 1 to 500. `after` gives the next ones."],
		["rows('goals', { where: { options: 'x' } })", "goals.options is JSON, which can't be searched. Give what you search for a column of its own."],
		["rows('goals', { where: { year: 'x' } })", 'goals.year has to be a whole number, not "x".'],
		["rows('goals', { after: 3 })", "`after` has to be the last row, as `rows` gave it."],
		["total('goals', { sum: 'title' })", "goals.title isn't a number, so it has no sum."],
	])
		assert.equal(await at.run(`return ${code}`), why);
});

test("days are the site's, and counts go by day, week, and two things at once", async () => {
	const commits = plain({ repos: { name: "text" }, commits: { repo: { to: "repos" }, at: "time", day: "day?", lines: "integer" } });
	const at = site();
	await at.make(commits);
	// Seven hours behind: the first is still on Sunday there.
	const run = (code) => at.run(code, commits, { clock: [[0, -420]] });
	const all = ["2026-12-21T06:59:59.999Z", "2026-12-21T07:00:00Z", "2026-12-21T07:00:30Z", "2026-12-28T06:59:00Z", "2026-12-28T07:00:00Z"].map((at, i) => ({ repo: i === 2 ? 2 : 1, at, day: at.slice(0, 10), lines: i }));
	assert.equal(await at.write({ add: { repos: [{ name: "A" }, { name: "B" }] } }, commits), "done");
	assert.equal(await at.write({ add: { commits: all } }, commits), "done");
	assert.deepEqual(await run("return days(['2026-12-21T06:59:59.999Z', '2026-12-21T07:00:00Z', ''])"), ["2026-12-20", "2026-12-21", ""]);
	assert.deepEqual(await run("return total('commits', { by: { at: 'day' } })"), [["2026-12-20", 1], ["2026-12-21", 2], ["2026-12-27", 1], ["2026-12-28", 1]].map(([by, total]) => ({ by, total })));
	assert.deepEqual(await run("return total('commits', { by: { at: 'week' }, sum: 'lines' })"), [["2026-12-14", 0], ["2026-12-21", 6], ["2026-12-28", 4]].map(([by, total]) => ({ by, total })));
	assert.deepEqual(await run("return total('commits', { by: ['repo', { day: 'week' }] })"), [[[1, "2026-12-21"], 2], [[1, "2026-12-28"], 2], [[2, "2026-12-21"], 1]].map(([by, total]) => ({ by, total })));
	assert.equal(await run("return total('commits', { where: { at: { from: '2026-12-21', to: '2026-12-21' } } })"), 2);
	assert.equal(await run("return total('commits', { where: { at: { after: '2026-12-21', before: '2026-12-28' } } })"), 1);
	assert.equal(await run("return total('commits', { where: { at: { after: '2026-12-21T07:00:30Z' } } })"), 2);
	assert.match(await run("return total('commits', { by: { lines: 'week' } })"), /can't be grouped by "week"/);
	assert.match(await run("return total('commits', { by: ['repo', 'day', 'lines'] })"), /one or two columns/);
});

test("what is private isn't there when it is for everyone, and neither is what belongs to it", async () => {
	const trips = { ...plain({ trips: { name: "text", open: "yes/no" }, stops: { trip: { to: "trips" }, name: "text" }, photos: { stop: { to: "stops?" }, name: "text" } }), subjects: { table: "trips", name: "name", slug: "name", public: "open" } };
	const at = site();
	await at.make(trips);
	assert.equal(await at.write({ add: { trips: [{ name: "Open", open: true }, { name: "Closed", open: false }] } }, trips), "done");
	assert.deepEqual(at.all("SELECT plugin, row_id, name, is_public FROM subjects ORDER BY row_id"), [{ plugin: "plain", row_id: 1, name: "Open", is_public: 1 }, { plugin: "plain", row_id: 2, name: "Closed", is_public: 0 }]);
	assert.equal(await at.write({ add: { stops: [{ trip: 1, name: "a" }, { trip: 2, name: "b" }] } }, trips), "done");
	assert.equal(await at.write({ add: { photos: [{ stop: 1, name: "x" }, { stop: 2, name: "y" }, { stop: null, name: "z" }] } }, trips), "done");
	const code = "return [await total('trips'), (await rows('stops')).map((x) => x.name), (await rows('photos')).map((x) => x.name), await row('trips', 2) && 'there', (await total('stops', { by: 'trip' })).length]";
	assert.deepEqual(await at.run(code, trips), [2, ["a", "b"], ["x", "y", "z"], "there", 2]);
	assert.deepEqual(await at.run(code, trips, { public: true }), [1, ["a"], ["x", "z"], null, 1]);
	assert.match(await at.does({ plugin: { ...trips, subjects: { table: "trips", public: "name" } }, make: true }), /yes\/no column/);
});
