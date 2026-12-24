// Makes an export of the database one that can be loaded again:
//
//     node tools/restorable.mjs backup.sql             writes backup-restorable.sql
//
// `wrangler d1 export` writes rows before the tables that they point at, and triggers before the views that they are on.
// Loading that stops with "no such table". Here the tables come first and the triggers last. Nothing else is changed.
import { readFileSync, writeFileSync } from "node:fs";

/** The same SQL in an order that can be loaded. What is in quotes or a comment is only text, whatever it says. */
export function restorable(sql) {
	const parts = [{ at: 0, kind: "" }];
	const token = /'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/|(?<=^|\n)(?:CREATE\s+(\w+)|INSERT|DELETE|UPDATE|PRAGMA)\b/g;
	for (const m of sql.matchAll(token)) {
		if (/^['"/-]/.test(m[0])) continue;
		const kind = m[1]?.toUpperCase() ?? "";
		// What a trigger does belongs to it. In an export only other things to create come after one.
		if (!kind && parts.at(-1).kind === "TRIGGER") continue;
		parts.push({ at: m.index, kind });
	}
	const out = { first: [], tables: [], rest: [], triggers: [] };
	parts.forEach(({ at, kind }, i) => {
		const part = sql.slice(at, parts[i + 1]?.at);
		if (!part) return;
		const where = kind === "TABLE" ? "tables" : kind === "TRIGGER" ? "triggers" : /^PRAGMA\b/.test(part) ? "first" : "rest";
		out[where].push(part.endsWith("\n") ? part : `${part}\n`);
	});
	return [...out.first, ...out.tables, ...out.rest, ...out.triggers].join("");
}

if (import.meta.main) {
	const file = process.argv[2];
	if (!file?.endsWith(".sql")) {
		console.error("Usage: node tools/restorable.mjs backup.sql");
		process.exit(2);
	}
	const to = file.replace(/\.sql$/, "-restorable.sql");
	writeFileSync(to, restorable(readFileSync(file, "utf8")), { mode: 0o600, flag: "wx" });
	console.log(`Wrote ${to}`);
}
