// Sets the site's time zone, with its clock changes until 2100, since a Worker has no list of those:
//
//     node tools/time_zone.mjs America/Denver          sets it for the local Ichor (stop `npm run dev` first)
//     node tools/time_zone.mjs America/Denver --sql    writes the SQL that sets it, for a database elsewhere
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const zone = process.argv.slice(2).find((a) => !a.startsWith("--"));
let format;
try {
	if (!zone) throw new Error();
	format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
} catch {
	console.error("Usage: node tools/time_zone.mjs <a time zone, like America/Denver or Europe/Berlin> [--sql]");
	process.exit(2);
}

// Some clocks change at half past the hour in UTC, as in Adelaide.
const HALF = 1800;
const WEEK = 7 * 48;

/** Minutes east of UTC at a half hour since 1970. */
function offset(half) {
	const p = Object.fromEntries(format.formatToParts(half * HALF * 1000).map((x) => [x.type, Number(x.value)]));
	return Math.round(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 60_000 - half * 30);
}

// The same as clock_changes in export_webstead.py: [[seconds since 1970, minutes east of UTC from then on], ..]
let changes = [[-(2 ** 40), offset(0)]];
for (let start = 0; start < 130 * 366 * 48; start += WEEK) {
	let low = start;
	const high = start + WEEK;
	while (offset(high) !== changes.at(-1)[1]) {
		let [a, b] = [low, high];
		while (b - a > 1) {
			const middle = Math.floor((a + b) / 2);
			if (offset(middle) === changes.at(-1)[1]) a = middle;
			else b = middle;
		}
		changes.push([b * HALF, offset(b)]);
		low = b;
	}
}
if (changes.length === 1 && changes[0][1] === 0) changes = [];

const sql = `UPDATE site SET time_zone = '${zone.replaceAll("'", "''")}', clock_changes = '${JSON.stringify(changes)}'`;
if (process.argv.includes("--sql")) {
	console.log(`${sql};`);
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
		await (await mf.getD1Database("DB")).prepare(sql).run();
	} finally {
		await mf.dispose();
	}
	console.log(`The site is on the time of ${zone}.`);
}
