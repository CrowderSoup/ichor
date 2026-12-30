// Runs plugins on a real SQLite: packages/tables_run asks, and this answers as D1 does.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { after } from "node:test";

const root = join(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "ichor-tables-"));
const env = { ...process.env, PATH: [process.env.PATH, join(process.env.HOME ?? "", ".blood/bin")].join(delimiter) };
const built = spawnSync(process.env.BLOOD ?? "blood", ["build", "tables_run.main", "-o", join(temp, "run")], { cwd: root, env, encoding: "utf8" });
const running = new Set();
after(() => {
	for (const child of running) child.kill();
	rmSync(temp, { recursive: true, force: true });
});

export const goals = JSON.parse(readFileSync(join(root, "plugins/goals/plugin.json"), "utf8"));

/** As the migration makes it, with what posts need for it. */
const SUBJECTS = `${/CREATE TABLE subjects[\s\S]*?\n\);/.exec(readFileSync(join(root, "migrations/0023_subjects.sql"), "utf8"))[0]} ALTER TABLE posts ADD COLUMN subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL;`;

/** A site with posts 1 to 3 and nothing of the plugin yet, or with a database of its own. */
export function site(db) {
	assert.equal(built.status, 0, built.stderr);
	if (!db) {
		db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
		db.exec("CREATE TABLE posts (id INTEGER PRIMARY KEY); INSERT INTO posts VALUES (1), (2), (3); CREATE TABLE plugin_undo (id TEXT PRIMARY KEY, plugin TEXT, data TEXT, created_at TEXT); CREATE TABLE plugins (name TEXT PRIMARY KEY, changes INTEGER NOT NULL DEFAULT 0);\n" + SUBJECTS);
	}
	const child = spawn(join(temp, "run"), { stdio: ["pipe", "pipe", "inherit"] });
	running.add(child);
	const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
	// `now` is the moment that the database says it is.
	const at = { db, sql: [], before: null, now: "now" };
	/** Does one thing, and gives what came of it. */
	at.does = async (thing) => {
		child.stdin.write(`${JSON.stringify(thing)}\n`);
		while (true) {
			const { value, done } = await lines.next();
			assert(!done, "it stopped");
			const said = JSON.parse(value);
			if ("done" in said) return said.done;
			let answer = [];
			try {
				if (said.query) {
					at.sql.push(said.query[0]);
					answer = db.prepare(said.query[0].replaceAll("'now'", `'${at.now}'`)).all(...said.query[1]);
				} else {
					// Someone else is quicker.
					at.before?.();
					at.before = null;
					db.exec("BEGIN");
					try {
						for (const [sql, params] of said.batch) db.prepare(sql).all(...params);
						db.exec("COMMIT");
					} catch (e) {
						db.exec("ROLLBACK");
						throw e;
					}
				}
			} catch (e) {
				answer = `D1_ERROR: ${e.message}: SQLITE_ERROR`;
			}
			child.stdin.write(`${JSON.stringify(answer)}\n`);
		}
	};
	at.make = (plugin = goals) => at.does({ plugin, make: true });
	at.write = (write, plugin = goals) => at.does({ plugin, write });
	/** Writes what a plugin found by itself. */
	at.found = (found, plugin = goals) => at.does({ plugin, found });
	/** Takes back the last write that can be. */
	at.undo = (plugin = goals) => at.does({ plugin, undo: db.prepare("SELECT id FROM plugin_undo ORDER BY rowid DESC LIMIT 1").get()?.id ?? "" });
	/** What the plugin's code returns, or why it stopped. */
	at.run = async (code, plugin = goals, more = {}) => {
		const said = await at.does({ plugin, code, ...more });
		return Array.isArray(said) ? said[0] : said.why;
	};
	at.stop = () => (child.kill(), running.delete(child));
	at.all = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
	return at;
}
