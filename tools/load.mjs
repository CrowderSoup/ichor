// Puts a folder from tools/export_webstead.py into the local Ichor:
//
//     node tools/load.mjs export
//
// or into a deployed one, which `npx wrangler login` must allow and ICHOR_D1_ID must name:
//
//     ICHOR_D1_ID=... node tools/load.mjs export --remote [--no-visits]
//
// It replaces the content that is there: posts, pages, projects, themes and settings. Tokens stay.
// The rows go in as one transaction, after the files, so a failure leaves the old content. Visits
// follow in pieces, since there can be hundreds of thousands.
// Stop `npm run dev` first, since both would write to the same files. A deployed one can stay up: D1 answers
// nothing for the seconds that the import takes. It asks before it replaces anything.
import { spawnSync } from "node:child_process";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { createInterface as createPrompt } from "node:readline/promises";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const options = process.argv.slice(2).filter((a) => a.startsWith("--"));
const [folder] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!folder || options.some((o) => !["--remote", "--no-visits", "--yes"].includes(o))) {
	console.error("Usage: node tools/load.mjs <folder> [--remote] [--no-visits] [--yes]");
	process.exit(2);
}
const site = process.env.ICHOR_NAME || "ichor";
const remote = options.includes("--remote");
const database = process.env.ICHOR_D1_ID ?? "00000000-0000-4000-8000-000000000000";
if (remote && !process.env.ICHOR_D1_ID) {
	console.error("Set ICHOR_D1_ID to the id of the deployed database.");
	process.exit(2);
}
const port = process.env.PORT ?? 8787;
if (!remote && await fetch(`http://localhost:${port}/healthz`).then(() => true, () => false)) {
	console.error(`Something is running on localhost:${port}. Stop \`npm run dev\` first.`);
	process.exit(1);
}

const tables = JSON.parse(await readFile(join(folder, "data.json"), "utf8"));
const files = JSON.parse(await readFile(join(folder, "files.json"), "utf8"));
// Here a statement and its rows go to D1 apart, 2 MB at most. In a file for a deployed one they are one text of 100 kB.
const MOST = remote ? 60_000 : 300_000;

/** Rows as JSON in one parameter. */
function* inserts({ name, columns, rows }) {
	const sql = `INSERT INTO ${name} (${columns.join(", ")}) SELECT ${columns.map((_, i) => `json_extract(value, '$[${i}]')`).join(", ")} FROM json_each(?)`;
	let chunk = [];
	let size = 0;
	for (const row of rows) {
		const json = JSON.stringify(row);
		if (chunk.length && size + weight(json) > MOST) {
			yield { sql, params: [`[${chunk.join(",")}]`] };
			chunk = [];
			size = 0;
		}
		chunk.push(json);
		size += weight(json);
	}
	if (chunk.length) yield { sql, params: [`[${chunk.join(",")}]`] };
}

const weight = (json) => (remote ? Buffer.byteLength(quoted(json)) : json.length);
const quoted = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${v.replaceAll("'", "''")}'`);

/** Everything that replaces the content, in order. */
function content(withVisits) {
	const statements = [
		{ sql: "UPDATE site SET home_page_id = NULL, favicon_id = NULL, site_author_id = NULL, main_menu_id = NULL, footer_menu_id = NULL" },
		{ sql: "UPDATE themes SET published_revision_id = NULL, draft_revision_id = NULL" },
	];
	if (withVisits) statements.unshift({ sql: "DELETE FROM visits" });
	// Without its visits the agents of an export would replace those that visits here still point at.
	for (const { name } of [...tables].reverse()) if (name !== "site" && (withVisits || name !== "agents")) statements.push({ sql: `DELETE FROM ${name}` });
	for (const table of tables) {
		if (table.name === "site") {
			statements.push({ sql: `UPDATE site SET ${table.columns.map((c) => `${c} = ?`).join(", ")} WHERE id = 1`, params: table.rows[0] });
		} else if (table.name === "themes") {
			// Themes and their revisions point at each other, so the pointers come after both.
			const bare = table.rows.map((row) => row.map((v, i) => (table.columns[i].endsWith("_revision_id") ? null : v)));
			statements.push(...inserts({ ...table, rows: bare }));
		} else if (withVisits || table.name !== "agents") {
			statements.push(...inserts(table));
		}
		if (table.name === "theme_revisions") {
			const themes = tables.find((t) => t.name === "themes");
			const at = (row, column) => row[themes.columns.indexOf(column)];
			for (const row of themes.rows) {
				statements.push({
					sql: "UPDATE themes SET published_revision_id = ?, draft_revision_id = ? WHERE id = ?",
					params: [at(row, "published_revision_id"), at(row, "draft_revision_id"), at(row, "id")],
				});
			}
		}
	}
	// Webstead keeps exactly where an activity began, which is mostly someone's home.
	const places = (at) => ["x-start-latlng", "x-end-latlng"].map((x) => `'$.${at}activity[0].properties."${x}"'`).join(", ");
	statements.push({ sql: `UPDATE posts SET mf2 = json_remove(mf2, ${places("")}) WHERE kind = 'activity'` });
	statements.push({ sql: `UPDATE post_revisions SET snapshot = json_remove(snapshot, ${places("mf2.")}) WHERE snapshot IS NOT NULL` });
	return statements;
}

const visits = join(folder, "visits.jsonl");
const withVisits = existsSync(visits) && !options.includes("--no-visits");

/** The visits, as statements of some hundreds each. */
async function* visitRows() {
	const columns = ["path", "referrer", "agent_id", "visitor", "country", "status", "is_bot", "started_at"];
	let rows = [];
	for await (const line of createInterface({ input: createReadStream(visits) })) {
		rows.push(JSON.parse(line));
		if (rows.length === 2000) {
			yield* inserts({ name: "visits", columns, rows });
			rows = [];
		}
	}
	yield* inserts({ name: "visits", columns, rows });
}

const counted = tables.filter((t) => withVisits || t.name !== "agents");
const summary = () => `Loaded ${counted.reduce((n, t) => n + t.rows.length, 0)} rows and ${Object.keys(files).length} files.`;
await (remote ? loadRemote() : loadLocal());

async function loadLocal() {
	const mf = new Miniflare(
		convertV4MiniflareOptions({
			modules: true,
			script: "export default { fetch() { return new Response() } }",
			compatibilityDate: "2026-12-01",
			d1Databases: { DB: database },
			r2Buckets: { FILES: `${site}-files` },
			// Where `npm run dev` keeps them.
			resourcePersistencePath: join(import.meta.dirname, "../.cloudflare/state/v3"),
		}),
	);
	try {
		const db = await mf.getD1Database("DB");
		const bucket = await mf.getR2Bucket("FILES");
		for (const [key, { file, content_type }] of Object.entries(files)) {
			await bucket.put(key, await readFile(join(folder, "files", file)), { httpMetadata: { contentType: content_type } });
		}
		const ready = ({ sql, params = [] }) => db.prepare(sql).bind(...params);
		await db.batch(content(withVisits).map(ready));
		for (const { name, rows } of counted) {
			const n = await db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).first("n");
			if (n !== rows.length) throw new Error(`${name} has ${n} rows and the export ${rows.length}`);
		}
		if (withVisits) {
			for await (const s of visitRows()) await ready(s).run();
			console.log(`Loaded ${await db.prepare("SELECT COUNT(*) AS n FROM visits").first("n")} visits.`);
		}
		console.log(summary());
	} finally {
		await mf.dispose();
	}
}

/** Through Wrangler: the files in bulk, then the rows as SQL files, which D1 takes in whole or not at all. */
async function loadRemote() {
	const work = await mkdtemp(join(tmpdir(), "ichor-load-"));
	// Only for trying this out: "--local --persist-to <folder>" instead of a deployed database.
	const where = process.env.ICHOR_LOAD_WHERE?.split(" ") ?? ["--remote"];
	const config = join(work, "wrangler.json");
	const wrangler = (args, quiet) => {
		const ran = spawnSync("npx", ["wrangler", ...args, "--config", config, ...where], { cwd: join(import.meta.dirname, ".."), encoding: "utf8", env: { ...process.env, WRANGLER_HIDE_BANNER: "true" }, stdio: ["ignore", quiet ? "pipe" : "inherit", "inherit"], maxBuffer: 1 << 28 });
		if (ran.status !== 0) throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed. ${ran.stdout ?? ""}`);
		return ran.stdout;
	};
	const ask = (sql) => JSON.parse(wrangler(["d1", "execute", site, "--json", "--command", sql], true))[0].results;
	const text = ({ sql, params = [] }) => {
		let i = 0;
		const whole = `${sql.replace(/\?\d*/g, (mark) => quoted(params[mark.length > 1 ? Number(mark.slice(1)) - 1 : i++]))};\n`;
		if (Buffer.byteLength(whole) > 100_000) throw new Error(`One row is too long for D1's import: ${sql.slice(0, 60)}`);
		return whole;
	};
	try {
		await writeFile(config, JSON.stringify({ name: "ichor-load", compatibility_date: "2026-12-01", d1_databases: [{ binding: "DB", database_name: site, database_id: database }] }));
		const rows = join(work, "content.sql");
		await writeFile(rows, content(withVisits).map(text).join(""));
		const [now] = ask("SELECT (SELECT title FROM site) AS title, (SELECT COUNT(*) FROM posts) AS posts, (SELECT COUNT(*) FROM pages) AS pages");
		if (!options.includes("--yes")) {
			const prompt = createPrompt({ input: process.stdin, output: process.stdout });
			const said = await prompt.question(`This replaces what is there: "${now.title}", ${now.posts} posts and ${now.pages} pages. Type "replace" to go on: `);
			prompt.close();
			if (said.trim() !== "replace") return console.log("Nothing was changed.");
		}
		// One content type goes with each call.
		const kinds = Map.groupBy(Object.entries(files), ([, { content_type }]) => content_type);
		for (const [kind, some] of kinds) {
			const list = join(work, "files.json");
			await writeFile(list, JSON.stringify(some.map(([key, { file }]) => ({ key, file: resolve(folder, "files", file) }))));
			wrangler(["r2", "bulk", "put", `${site}-files`, "--filename", list, "--content-type", kind, "--force"]);
		}
		wrangler(["d1", "execute", site, "--yes", "--file", rows], true);
		const found = ask(`SELECT ${counted.map(({ name }) => `(SELECT COUNT(*) FROM ${name}) AS ${name}`).join(", ")}`)[0];
		for (const t of counted) if (found[t.name] !== t.rows.length) throw new Error(`${t.name} has ${found[t.name]} rows and the export ${t.rows.length}`);
		console.log(summary());
		if (withVisits) {
			const list = join(work, "visits.sql");
			const out = createWriteStream(list);
			for await (const s of visitRows()) if (!out.write(text(s))) await new Promise((go) => out.once("drain", go));
			await new Promise((go) => out.end(go));
			wrangler(["d1", "execute", site, "--yes", "--file", list], true);
			console.log(`Loaded ${ask("SELECT COUNT(*) AS n FROM visits")[0].n} visits.`);
		}
	} finally {
		// It has everything in it that the export has.
		await rm(work, { recursive: true, force: true });
	}
}
