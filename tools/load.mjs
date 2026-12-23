// Puts a folder from tools/export_webstead.py into the local Ichor:
//
//     node tools/load.mjs export
//
// It replaces the content that is there: posts, pages, projects, themes and settings. Tokens stay.
// The rows go in as one transaction, after the files, so a failure leaves the old content. Visits
// follow in pieces, since there can be hundreds of thousands.
// Stop `npm run dev` first, since both would write to the same files.
import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const folder = process.argv[2];
if (!folder) {
	console.error("Usage: node tools/load.mjs <folder>");
	process.exit(2);
}
const port = process.env.PORT ?? 8787;
if (await fetch(`http://localhost:${port}/healthz`).then(() => true, () => false)) {
	console.error(`Something is running on localhost:${port}. Stop \`npm run dev\` first.`);
	process.exit(1);
}

const tables = JSON.parse(await readFile(join(folder, "data.json"), "utf8"));
const files = JSON.parse(await readFile(join(folder, "files.json"), "utf8"));
const mf = new Miniflare(
	convertV4MiniflareOptions({
		modules: true,
		script: "export default { fetch() { return new Response() } }",
		compatibilityDate: "2026-12-01",
		d1Databases: { DB: process.env.ICHOR_D1_ID ?? "00000000-0000-4000-8000-000000000000" },
		r2Buckets: { FILES: "ichor-files" },
		// Where `npm run dev` keeps them.
		resourcePersistencePath: join(import.meta.dirname, "../.cloudflare/state/v3"),
	}),
);

/** Rows as JSON in one parameter, so no value is ever part of the SQL. D1 takes 2 MB at most. */
function* inserts(db, { name, columns, rows }) {
	const sql = `INSERT INTO ${name} (${columns.join(", ")}) SELECT ${columns.map((_, i) => `json_extract(value, '$[${i}]')`).join(", ")} FROM json_each(?)`;
	let chunk = [];
	let size = 0;
	for (const row of rows) {
		const json = JSON.stringify(row);
		if (chunk.length && size + json.length > 300_000) {
			yield db.prepare(sql).bind(`[${chunk.join(",")}]`);
			chunk = [];
			size = 0;
		}
		chunk.push(json);
		size += json.length;
	}
	if (chunk.length) yield db.prepare(sql).bind(`[${chunk.join(",")}]`);
}

try {
	const db = await mf.getD1Database("DB");
	const bucket = await mf.getR2Bucket("FILES");
	for (const [key, { file, content_type }] of Object.entries(files)) {
		await bucket.put(key, await readFile(join(folder, "files", file)), { httpMetadata: { contentType: content_type } });
	}

	const statements = [
		db.prepare("UPDATE site SET home_page_id = NULL, favicon_id = NULL, site_author_id = NULL, main_menu_id = NULL, footer_menu_id = NULL"),
		db.prepare("UPDATE themes SET published_revision_id = NULL, draft_revision_id = NULL"),
	];
	const visits = join(folder, "visits.jsonl");
	if (existsSync(visits)) statements.unshift(db.prepare("DELETE FROM visits"));
	for (const { name } of [...tables].reverse()) if (name !== "site") statements.push(db.prepare(`DELETE FROM ${name}`));
	for (const table of tables) {
		if (table.name === "site") {
			const set = table.columns.map((c, i) => `${c} = json_extract(?1, '$[${i}]')`).join(", ");
			statements.push(db.prepare(`UPDATE site SET ${set} WHERE id = 1`).bind(JSON.stringify(table.rows[0])));
		} else if (table.name === "themes") {
			// Themes and their revisions point at each other, so the pointers come after both.
			const bare = table.rows.map((row) => row.map((v, i) => (table.columns[i].endsWith("_revision_id") ? null : v)));
			statements.push(...inserts(db, { ...table, rows: bare }));
		} else {
			statements.push(...inserts(db, table));
		}
		if (table.name === "theme_revisions") {
			const themes = tables.find((t) => t.name === "themes");
			const at = (row, column) => row[themes.columns.indexOf(column)];
			for (const row of themes.rows) {
				statements.push(
					db.prepare("UPDATE themes SET published_revision_id = ?, draft_revision_id = ? WHERE id = ?")
						.bind(at(row, "published_revision_id"), at(row, "draft_revision_id"), at(row, "id")),
				);
			}
		}
	}
	// Webstead keeps exactly where an activity began, which is mostly someone's home.
	statements.push(db.prepare(`UPDATE posts SET mf2 = json_remove(mf2, '$.activity[0].properties."x-start-latlng"', '$.activity[0].properties."x-end-latlng"') WHERE kind = 'activity'`));
	await db.batch(statements);

	for (const { name, rows } of tables) {
		const n = await db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).first("n");
		if (n !== rows.length) throw new Error(`${name} has ${n} rows and the export ${rows.length}`);
	}
	if (existsSync(visits)) {
		const sql = `INSERT INTO visits (path, referrer, agent_id, visitor, country, status, is_bot, started_at)
			SELECT ${[...Array(8).keys()].map((i) => `json_extract(value, '$[${i}]')`).join(", ")} FROM json_each(?)`;
		let lines = [];
		let n = 0;
		const put = async () => {
			if (lines.length) await db.prepare(sql).bind(`[${lines.join(",")}]`).run();
			n += lines.length;
			lines = [];
		};
		for await (const line of createInterface({ input: createReadStream(visits) })) {
			lines.push(line);
			if (lines.length === 2000) await put();
		}
		await put();
		console.log(`Loaded ${n} visits.`);
	}
	console.log(`Loaded ${tables.reduce((n, t) => n + t.rows.length, 0)} rows and ${Object.keys(files).length} files.`);
} finally {
	await mf.dispose();
}
