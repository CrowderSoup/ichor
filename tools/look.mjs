// Shows this version on this machine, with a copy of what is online, and sends nothing to anyone:
//
//     npm run look                     http://localhost:8788
//     npm run look -- --fresh          the same, with a new copy
//
// deploy.env says which site it copies. That one is only read, and what you change here stays here. The copy is made once and then kept in
// .cloudflare/look, with everything that is in your database, private things too. Delete that folder when you are done.
//
// This version may read other sites, without the owner's tokens. What would send something is refused, and named here.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseEnv } from "node:util";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { restorable } from "./restorable.mjs";

const root = join(import.meta.dirname, "..");
const DATABASE = "00000000-0000-4000-8000-000000000000";
const PORT = Number(process.env.PORT ?? 8788);
const look = join(root, ".cloudflare/look");
const copy = join(look, "copy");
const site = join(look, "site");
const bin = (name) => join(root, "node_modules/.bin", name);

function stop(message) {
	console.error(message);
	process.exit(1);
}
if (!existsSync(join(root, "deploy.env"))) stop("There is no deploy.env, so I don't know which site to copy.");
const online = parseEnv(readFileSync(join(root, "deploy.env"), "utf8"));
const name = online.ICHOR_NAME || "ichor";
if (await fetch(`http://localhost:${PORT}/healthz`).then(() => true, () => false)) stop(`Something is running on localhost:${PORT} already.`);

/** Runs something to its end, and stops here if that didn't work. */
function run(command, args, options = {}) {
	const r = spawnSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, ...options });
	if (r.status !== 0) stop(`That didn't work: ${args.slice(0, 4).join(" ")}\n${r.stdout ?? ""}${r.stderr ?? ""}`);
}

/** Does something with all of them, some at a time. */
async function each(all, some, does) {
	const line = [...all];
	await Promise.all(Array.from({ length: some }, async () => { while (line.length) await does(line.shift()); }));
}

// --- The copy --------------------------------------------------------------------------------

if (process.argv.includes("--fresh")) rmSync(copy, { recursive: true, force: true });
if (!existsSync(join(copy, "done"))) await makeCopy();

async function makeCopy() {
	mkdirSync(join(copy, "files"), { recursive: true, mode: 0o700 });
	const sql = join(copy, "database.sql");
	if (!existsSync(sql)) {
		console.log("Copying the database...");
		run(bin("wrangler"), ["d1", "export", name, "--remote", "--output", `${sql}.new`], { env: { ...process.env, ...online } });
		renameSync(`${sql}.new`, sql);
	}
	const db = new DatabaseSync(":memory:");
	db.exec("PRAGMA foreign_keys = OFF");
	const text = readFileSync(sql, "utf8");
	db.exec(restorable(text));
	// Also those that only a text or an account names.
	const keys = [...new Set([...db.prepare("SELECT key FROM files").all().map((row) => row.key), ...text.match(/\buploads\/[\w/.-]+\.\w+/g) ?? []])];
	const address = `https://${(online.ICHOR_DOMAINS ?? "").split(/[\s,]+/).find(Boolean) ?? new URL(db.prepare("SELECT site_url FROM site").get().site_url).host}`;
	console.log(`Copying ${keys.length} files from ${address}...`);
	const missing = [];
	await each(keys, 8, async (key) => {
		if (existsSync(fileOf(`media/${key}`))) return;
		const res = await fetch(`${address}/media/${key}`).catch(() => null);
		if (res?.ok) keep(`media/${key}`, Buffer.from(await res.arrayBuffer()));
		// What isn't there online isn't here either.
		else if (res?.status !== 404) missing.push(key);
	});
	if (missing.length) console.log(`${missing.length} of them couldn't be had, so they are missing here too.`);
	const themes = new Set();
	for (const { files, bundle } of db.prepare("SELECT files, bundle FROM theme_revisions").all()) {
		if (bundle) themes.add(`themes/bundles/${bundle}.json`);
		// The templates are in the bundle.
		for (const [path, { sha256 }] of Object.entries(JSON.parse(files))) if (path.startsWith("static/")) themes.add(`themes/files/${sha256}`);
	}
	console.log(`Copying ${themes.size} files of your themes...`);
	await each(themes, 6, async (key) => existsSync(fileOf(key)) || new Promise((resolve, reject) => {
		const child = spawn(bin("wrangler"), ["r2", "object", "get", `${name}-files/${key}`, "--remote", "--file", fileOf(key)], { cwd: root, env: { ...process.env, ...online }, stdio: "ignore" });
		child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${key} couldn't be copied.`))));
	}));
	writeFileSync(join(copy, "done"), "");
}

function fileOf(key) { return join(copy, "files", encodeURIComponent(key)); }
function keep(key, bytes) { writeFileSync(fileOf(key), bytes); }

// --- This version, with it -------------------------------------------------------------------

console.log("Building...");
run("npm", ["run", "build"]);
rmSync(site, { recursive: true, force: true });
mkdirSync(join(site, "tmp"), { recursive: true, mode: 0o700 });
for (const file of readdirSync(root)) if (/\.(js|ts)$/.test(file) || ["package.json", "build", "host", "migrations"].includes(file)) cpSync(join(root, file), join(site, file), { recursive: true });
symlinkSync(join(root, "node_modules"), join(site, "node_modules"));
const state = join(site, ".cloudflare/state/v3");
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: "export default { fetch() { return new Response() } }", compatibilityDate: "2026-12-01", d1Databases: { DB: DATABASE }, r2Buckets: { FILES: `${name}-files` }, resourcePersistencePath: state }));
await (await mf.getD1Database("DB")).prepare("SELECT 1").run();
const bucket = await mf.getR2Bucket("FILES");
await each(readdirSync(join(copy, "files")), 8, (file) => bucket.put(decodeURIComponent(file), readFileSync(join(copy, "files", file))));
await mf.dispose();
const folder = join(state, "d1/miniflare-D1DatabaseObject");
const db = new DatabaseSync(join(folder, readdirSync(folder).find((file) => file.endsWith(".sqlite") && file !== "metadata.sqlite")));
db.exec("PRAGMA foreign_keys = OFF");
db.exec(`BEGIN; ${restorable(readFileSync(join(copy, "database.sql"), "utf8")).replace(/^PRAGMA defer_foreign_keys.*$/m, "")}; COMMIT`);
// Nothing that was waiting to be sent is, and nobody's token is here.
db.exec("DELETE FROM jobs; UPDATE accounts SET token = '', refresh_token = ''");
const key = spawnSync(process.execPath, [join(root, "tools/owner_key.mjs"), "--sql"], { encoding: "utf8" });
db.exec(key.stdout);
db.close();
const env = { ...process.env, ICHOR_NAME: name, ICHOR_LOOK: `http://127.0.0.1:${PORT + 1}`, FORGEJO_URL: online.FORGEJO_URL ?? "", FORGEJO_MIRROR_URL: online.FORGEJO_MIRROR_URL ?? "", TMPDIR: join(site, "tmp") };
for (const key of ["ICHOR_D1_ID", "ICHOR_DOMAINS", "ICHOR_SECRETS", "ICHOR_PRETEND", "ICHOR_PART"]) delete env[key];
console.log("Updating its tables...");
run(bin("cf"), ["d1", "migrations", "apply", DATABASE, "--local"], { cwd: site, env });

/** Stands in for every other site: the address is http://<this>/<host>/<path>, with the query in a header. */
createServer(async (req, res) => {
	const [, host, path = "/"] = req.url.match(/^\/([^/]+)(\/.*)?$/) ?? [];
	const address = `https://${host}${path}${req.headers["x-query"] ?? ""}`;
	req.resume();
	if (!["GET", "HEAD"].includes(req.method)) {
		console.log(`Not sent: ${req.method} ${address.split("?")[0]}`);
		return res.writeHead(403, { "Content-Type": "application/json" }).end('{"error":"Nothing is sent from this copy."}');
	}
	try {
		const got = await fetch(address, { method: req.method, redirect: "manual", headers: { accept: req.headers.accept ?? "*/*", "user-agent": "Ichor" }, signal: AbortSignal.timeout(15_000) });
		const headers = Object.fromEntries([...got.headers].filter(([key]) => !["content-encoding", "content-length", "transfer-encoding", "connection"].includes(key)));
		res.writeHead(got.status, headers).end(Buffer.from(await got.arrayBuffer()));
	} catch {
		res.writeHead(502).end();
	}
}).listen(PORT + 1, "127.0.0.1");

const server = spawn(bin("cf"), ["dev", "--port", String(PORT), "--inspector-port", String(PORT + 2)], { cwd: site, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => {
	log = (log + data).slice(-5000);
	if (/error/i.test(data)) process.stderr.write(data);
});
process.on("exit", () => { try { process.kill(-server.pid, "SIGKILL"); } catch {} });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
const here = `http://localhost:${PORT}`;
for (let tries = 0; !(await fetch(`${here}/healthz`).then((r) => r.ok, () => false)); tries++) {
	if (tries > 240 || server.exitCode !== null) stop(`The site didn't start.\n${log}`);
	await new Promise((resolve) => setTimeout(resolve, 250));
}
await fetch(here);
console.log(`\n${key.stderr.trim()}\n\nYour site:   ${here}\nIts admin:   ${here}/admin/\n\nNothing is sent from here, and your connections have no tokens, so they say that they need a look. Stop it with Ctrl+C.`);
