// The database of the Ichor on this machine, for tools that write to it while it isn't running.
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

/** Runs statements there, all or none. */
export async function write(statements) {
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
		await db.batch(statements.map((s) => db.prepare(s)));
	} finally {
		await mf.dispose();
	}
}
