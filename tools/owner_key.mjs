// Makes the key that the owner signs in with, and shows it once:
//
//     node tools/owner_key.mjs          sets it for the local Ichor (stop `npm run dev` first)
//     node tools/owner_key.mjs --sql    writes the SQL that sets it, for a database elsewhere
//
// It replaces the old key and signs every browser out.
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const key = randomBytes(24).toString("base64url");
const hash = createHash("sha256").update(key).digest("hex");
const sql = [
	`INSERT OR REPLACE INTO owner_key VALUES (1, '${hash}', strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`,
	"DELETE FROM sessions",
];
if (process.argv.includes("--sql")) {
	console.log(`${sql.join(";\n")};`);
} else {
	if (await fetch("http://localhost:8787/healthz").then(() => true, () => false)) {
		console.error("Something is running on localhost:8787. Stop `npm run dev` first.");
		process.exit(1);
	}
	const mf = new Miniflare(
		convertV4MiniflareOptions({
			modules: true,
			script: "export default { fetch() { return new Response() } }",
			compatibilityDate: "2026-12-01",
			d1Databases: { DB: process.env.ICHOR_D1_ID ?? "00000000-0000-4000-8000-000000000000" },
			resourcePersistencePath: join(import.meta.dirname, "../.cloudflare/state/v3"),
		}),
	);
	try {
		const db = await mf.getD1Database("DB");
		await db.batch(sql.map((s) => db.prepare(s)));
	} finally {
		await mf.dispose();
	}
}
console.error(`The owner's key, which isn't kept anywhere:\n\n    ${key}\n`);
