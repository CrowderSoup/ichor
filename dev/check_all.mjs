// Runs the checks that need a site, each against its own: a fresh database, its own port, and a pretend rest of the web.
//
//     npm run check                        all of them, four at a time
//     npm run check -- writer reader       only check_writer.py and check_reader.py
//     npm run check -- --jobs 1
//
// All of it happens in temporary folders, so the site that `npm run dev` shows stays as it is. 
// check_editor.mjs, check_islands.mjs and check_screens.mjs need Chrome, and only run when they are named.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const root = join(import.meta.dirname, "..");
const DATABASE = "00000000-0000-4000-8000-000000000000";
const { values, positionals } = parseArgs({ allowPositionals: true, options: { jobs: { type: "string", default: "4" } } });

const known = readdirSync(import.meta.dirname).filter((name) => /^check_\w+\.(py|mjs)$/.test(name) && name !== "check_all.mjs");
/** What needs Chrome. */
const CHROME = ["check_editor.mjs", "check_islands.mjs", "check_screens.mjs"];
const short = (name) => name.replace(/^check_|\.\w+$/g, "");
const unknown = positionals.filter((name) => !known.some((file) => short(file) === name));
const jobs = Number(values.jobs);
if (unknown.length || !(jobs >= 1)) {
	console.error(unknown.length ? `No such check: ${unknown.join(", ")}. There are: ${known.map(short).join(", ")}` : "--jobs has to be 1 or more");
	process.exit(1);
}
const wanted = known.filter((name) => (positionals.length ? positionals.includes(short(name)) : !CHROME.includes(name)));

const servers = new Set();
const work = mkdtempSync(join(tmpdir(), "ichor-checks-"));
/** cf dev starts workerd, which has to go too, so each server is a group of its own. */
function end(server) {
	servers.delete(server);
	try {
		process.kill(-server.pid, "SIGKILL");
	} catch {}
}
function clean() {
	for (const server of servers) end(server);
	rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
process.on("exit", clean);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(130));

/** Runs something to its end: whether it went well, and what it said. */
function run(command, args, options) {
	return new Promise((resolve) => {
		const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], ...options });
		let said = "";
		for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (said += data));
		child.on("error", (error) => resolve({ ok: false, said: String(error) }));
		child.on("close", (code) => resolve({ ok: code === 0, said }));
	});
}

const freePort = () =>
	new Promise((resolve, reject) => {
		const server = createServer();
		server.on("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			server.close(() => resolve(port));
		});
	});

/** What a check starts from: the Worker as it was built, and a database with dev/seed in it. */
async function prepare() {
	const built = await run("npm", ["run", "build"], { cwd: root });
	if (!built.ok) return built;
	const site = join(work, "start");
	mkdirSync(site);
	for (const name of readdirSync(root)) if (/\.(js|ts)$/.test(name) || ["package.json", "build", "host", "migrations"].includes(name)) cpSync(join(root, name), join(site, name), { recursive: true });
	cpSync(join(root, "dev/seed"), join(site, "dev/seed"), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(site, "node_modules"));
	for (const more of [[], ["--dir", "dev/seed", "--table", "dev_seeds"]]) {
		const made = await run("node_modules/.bin/cf", ["d1", "migrations", "apply", DATABASE, "--local", ...more], { cwd: site });
		if (!made.ok) return made;
	}
	return { ok: true, said: "" };
}

async function check(name) {
	const site = join(work, short(name));
	cpSync(join(work, "start"), site, { recursive: true, verbatimSymlinks: true });
	const [port, pretend, inspector] = [await freePort(), await freePort(), await freePort()];
	// Miniflare leaves folders behind when it is stopped like this, so they go in here too.
	const own = join(site, "tmp");
	mkdirSync(own);
	const env = { ...process.env, ICHOR_CHECKS_PORT: String(pretend), TMPDIR: own };
	for (const key of ["ICHOR_NAME", "ICHOR_D1_ID", "ICHOR_DOMAINS", "ICHOR_SECRETS", "ICHOR_PRETEND", "MCP_RATE_LIMIT"]) delete env[key];
	if (name.endsWith(".py")) env.ICHOR_PRETEND = `http://127.0.0.1:${pretend}`;
	const base = `http://localhost:${port}`;
	const server = spawn("node_modules/.bin/cf", ["dev", "--port", String(port), "--inspector-port", String(inspector)], { cwd: site, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
	servers.add(server);
	let log = "";
	for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => (log += data));
	server.on("error", (error) => (log += error));
	try {
		for (let tries = 0; ; tries++) {
			const up = await fetch(`${base}/healthz`).then((r) => r.ok, () => false);
			if (up) break;
			if (tries > 240 || server.exitCode !== null) return { ok: false, said: `The site didn't start.\n${log.slice(-3000)}` };
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		const result = await run(name.endsWith(".py") ? "python3" : process.execPath, [join(import.meta.dirname, name), base], { cwd: site, env });
		// What the app couldn't do is in the server's log, and says more than the check can.
		const errors = log.split("\n").filter((line) => /error/i.test(line)).slice(-10).join("\n");
		return result.ok ? result : { ok: false, said: `${result.said.trim()}\n${errors}`, locked: log.includes("SQLITE_BUSY") };
	} finally {
		end(server);
		rmSync(site, { recursive: true, force: true, maxRetries: 5 });
	}
}

const ready = await prepare();
if (!ready.ok) {
	console.error(ready.said);
	process.exit(1);
}
const failed = [];
const line = [...wanted];
await Promise.all(
	Array.from({ length: Math.min(jobs, line.length) }, async () => {
		while (line.length) {
			const name = line.shift();
			let { ok, said, locked } = await check(name);
			// A check writes to the site's database from outside, which only happens here. Once in a while that is in the site's way.
			if (locked) {
				console.log(`  ${short(name)}: the database was locked, so it runs again`);
				({ ok, said } = await check(name));
			}
			if (!ok) failed.push(short(name));
			console.log(ok ? `✔ ${short(name)}: ${said.trim().split("\n").at(-1)}` : `✖ ${short(name)}\n${said.trim().replace(/^/gm, "    ")}`);
		}
	}),
);
console.log(failed.length ? `Failed: ${failed.join(", ")}` : `All ${wanted.length} went well.`);
process.exit(failed.length ? 1 : 0);
