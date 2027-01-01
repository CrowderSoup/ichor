// Works on the Ichor that is online, with what deploy.env says:
//
//     npm run deploy                                   new tables, then the program
//     npm run online owner-key                         a new key to sign in with, shown once
//     npm run online passkey                           a code to scan, which makes a passkey and signs in with it
//     npm run online time-zone America/Denver
//
// `-- --dry-run` after any of them shows what would be run, and changes nothing.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { drawn, newLink } from "./passkey.mjs";

const root = join(import.meta.dirname, "..");
const [what, ...rest] = process.argv.slice(2);
const dry = rest.includes("--dry-run");
const args = rest.filter((a) => a !== "--dry-run");

function stop(message) {
	console.error(message);
	process.exit(1);
}

if (!["deploy", "owner-key", "passkey", "time-zone"].includes(what)) stop("Usage: npm run deploy, npm run online owner-key, npm run online passkey, or npm run online time-zone <zone>");
if (!existsSync(join(root, "deploy.env"))) stop("There is no deploy.env yet. Make it with: cp deploy.env.sample deploy.env");
// What the file says wins over the shell, so that one site's settings can't end up in another's.
const env = { ...process.env, ...parseEnv(readFileSync(join(root, "deploy.env"), "utf8")) };
if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(env.ICHOR_D1_ID ?? "")) stop("ICHOR_D1_ID in deploy.env has to be your database's id. `npx cf d1 list` shows it as \"uuid\".");
if (env.ICHOR_PRETEND) stop("ICHOR_PRETEND is only for checks on this machine. Take it out of your shell first: unset ICHOR_PRETEND");
if (env.CLOUDFLARE_API_TOKEN) console.error("Note: CLOUDFLARE_API_TOKEN is set, so it is used instead of your own sign-in. To change that: unset CLOUDFLARE_API_TOKEN");

function run(command, given, quiet = false, cwd = root) {
	if (dry) return console.log(`would run: ${command} ${given.map((a) => (a.length > 60 ? `'${a.slice(0, 40)}...'` : a)).join(" ")}`);
	const r = spawnSync(command === "node" ? process.execPath : join(root, "node_modules/.bin", command), given, { cwd, env, stdio: quiet ? ["ignore", "pipe", "inherit"] : "inherit", encoding: "utf8" });
	if (r.error) stop(`Couldn't run ${command}: ${r.error.message}. Has \`npm install\` been run?`);
	if (r.status !== 0) {
		if (quiet) console.error(r.stdout);
		stop(`That didn't work, so nothing after it was done: ${command} ${given.slice(0, 3).join(" ")}`);
	}
}

/** What cf knows, as data. */
function look(...given) {
	const r = spawnSync(join(root, "node_modules/.bin/cf"), given, { cwd: root, env, stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" });
	try {
		return JSON.parse(r.stdout);
	} catch {
		stop(`Cloudflare didn't answer this: cf ${given.join(" ")}. Sign in with: npx cf auth login`);
	}
}

/** The names of the secrets that a Worker has. None, when it isn't there yet. */
function secretsOf(worker) {
	const r = spawnSync(join(root, "node_modules/.bin/cf"), ["workers", "secrets", "list", "--worker", worker], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
	if (/Worker does not exist/.test(`${r.stdout}${r.stderr}`)) return [];
	try {
		return JSON.parse(r.stdout).map((secret) => secret.name);
	} catch {
		stop(`Cloudflare didn't say which secrets ${worker} has. Sign in with: npx cf auth login`);
	}
}

/** The site's own addresses. */
const domains = (env.ICHOR_DOMAINS ?? "").split(/[\s,]+/).filter(Boolean);
const addresses = () => (domains.length ? domains.map((domain) => `https://${domain}`) : [look("workers", "get", env.ICHOR_NAME || "ichor").subdomain.url]);

/** Asks something every few seconds until it is so, or someone presses Enter. */
async function until(is_so, minutes) {
	let stopped = false;
	const stop = () => (stopped = true);
	if (process.stdin.isTTY) process.stdin.once("data", stop).resume();
	try {
		for (const end = Date.now() + minutes * 60_000; !stopped && Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 2000))) if (await is_so()) return true;
		return false;
	} finally {
		process.stdin.off("data", stop).pause();
	}
}

/** One number out of the database, or null when it doesn't answer. */
const count = (query) =>
	new Promise((resolve) => {
		const child = spawn(join(root, "node_modules/.bin/cf"), ["d1", "query", env.ICHOR_D1_ID, "--sql", query], { cwd: root, env, stdio: ["ignore", "pipe", "ignore"] });
		let said = "";
		child.stdout.on("data", (data) => (said += data));
		child.on("error", () => resolve(null));
		child.on("close", () => {
			try {
				resolve(JSON.parse(said).flatMap((r) => r.results ?? [r])[0].n);
			} catch {
				resolve(null);
			}
		});
	});

/** The SQL that a tool writes, and what it tells the owner. */
function sql(tool, given = []) {
	const r = spawnSync(process.execPath, [join(root, "tools", tool), ...given, "--sql"], { encoding: "utf8" });
	if (r.status !== 0) stop(r.stderr.trim());
	return [r.stdout.trim(), r.stderr];
}

if (what === "deploy") {
	const names = (env.ICHOR_SECRETS ?? "").split(/[\s,]+/).filter(Boolean);
	const file = join(root, "secrets.json");
	let secrets = {};
	try {
		if (existsSync(file)) secrets = JSON.parse(readFileSync(file, "utf8"));
	} catch (e) {
		stop(`secrets.json isn't valid JSON: ${e.message}`);
	}
	const unnamed = Object.keys(secrets).filter((n) => !names.includes(n));
	if (unnamed.length) stop(`secrets.json has ${unnamed.join(", ")}, which ICHOR_SECRETS in deploy.env doesn't name. Add the name there, or take it out of secrets.json.`);
	// What isn't in secrets.json may be online from an earlier deploy. Cloudflare refuses a name that has no value anywhere.
	let without = names.filter((n) => !secrets[n]);
	if (without.length && !dry) {
		const name = env.ICHOR_NAME || "ichor";
		const site = secretsOf(name);
		const jobs = secretsOf(`${name}-jobs`);
		without = without.filter((n) => !site.includes(n) || !jobs.includes(n));
		env.ICHOR_SECRETS = names.filter((n) => !without.includes(n)).join(" ");
	}
	const others = without.filter((n) => !n.startsWith("STORAGE_"));
	if (others.length) console.error(`Note: there is no value for ${others.join(", ")}, so what needs it stays off. Add it to secrets.json and deploy again.`);
	if (["STORAGE_KEY_ID", "STORAGE_SECRET"].some((n) => !names.includes(n) || without.includes(n))) console.error("Note: files can't be uploaded without a key for the storage. docs/deploy.md, step 4, says how to make one.");
	// The storage has an address of the account's own.
	if (!env.CLOUDFLARE_ACCOUNT_ID) {
		const { accounts = [] } = look("auth", "whoami");
		if (accounts.length !== 1) stop("You can use more than one Cloudflare account, so deploy.env has to say which: CLOUDFLARE_ACCOUNT_ID=<its id>. `npx cf auth whoami` shows them.");
		env.CLOUDFLARE_ACCOUNT_ID = accounts[0].id;
	}
	if (!dry && spawnSync(process.execPath, [join(root, "tools/packages.mjs")], { stdio: "inherit" }).status !== 0) process.exit(1);
	// Without a terminal to ask in, cf applies them right away.
	run("cf", ["d1", "migrations", "apply", env.ICHOR_D1_ID], true);
	if (!dry) console.log("The database is up to date.");
	const queue = `${env.ICHOR_NAME || "ichor"}-jobs`;
	if (!dry && !spawnSync(join(root, "node_modules/.bin/wrangler"), ["queues", "info", queue], { cwd: root, env, stdio: "ignore" }).status) console.log(`The queue ${queue} is there.`);
	else run("wrangler", ["queues", "create", queue]);
	// The same program twice (cloudflare.config.ts). Jobs first, so that nobody writes down work that only the older one knows.
	for (const part of ["jobs", "site"]) {
		env.ICHOR_PART = part;
		run("node", ["tools/build.mjs", "deploy", ...(existsSync(file) ? ["--secrets-file", "secrets.json"] : []), ...args]);
	}
	// Before there were two, the site had the clock. A schedule stays until someone says that there is none, which cloudflare.config.ts can't.
	const only = "build/no-clock.json";
	const routes = domains.map((pattern) => ({ pattern, custom_domain: true }));
	if (!dry) writeFileSync(join(root, only), JSON.stringify({ name: env.ICHOR_NAME || "ichor", compatibility_date: "2026-12-01", workers_dev: !domains.length, preview_urls: false, ...(domains.length ? { routes } : {}), triggers: { crons: [] } }));
	run("wrangler", ["triggers", "deploy", "--config", only]);
	// Browsers send files from the site's address to that of the storage, which only takes them if it is told so.
	const name = env.ICHOR_NAME || "ichor";
	const rule = "build/cors.json";
	if (!dry) {
		const origins = addresses();
		writeFileSync(join(root, rule), JSON.stringify({ rules: [{ allowed: { origins, methods: ["PUT"], headers: ["content-type"] }, maxAgeSeconds: 3600 }] }));
	}
	run("wrangler", ["r2", "bucket", "cors", "set", `${name}-files`, "--file", rule, "--force"]);
	// A passkey only works at the address where it was made.
	if (!dry) {
		const hosts = addresses().map((address) => `'${new URL(address).hostname}'`);
		if ((await count("SELECT count(*) AS n FROM passkeys")) > 0 && (await count(`SELECT count(*) AS n FROM passkeys WHERE host IN (${hosts.join(", ")})`)) === 0) console.log("Your passkeys were made at another address, so they don't work here. Make a new one with: npm run online passkey");
	}
} else if (what === "owner-key") {
	const [text, told] = sql("owner_key.mjs");
	run("cf", ["d1", "query", env.ICHOR_D1_ID, "--sql", text], true);
	if (!dry) console.log(told);
} else if (what === "passkey") {
	const [address] = addresses();
	const isUp = () => fetch(`${address}/healthz`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
	if (!dry && !(await isUp())) {
		console.log(`Waiting for ${address} to answer. A new address can take five minutes. Press Enter to go on without waiting.`);
		await until(isUp, 10);
	}
	const { link, hash, sql } = newLink(address);
	run("cf", ["d1", "query", env.ICHOR_D1_ID, "--sql", `${sql.join("; ")};`], true);
	if (!dry) {
		console.log(`\nScan this with your phone, and create your passkey there:\n\n${drawn(link)}\n\nOr open it here: ${link}\n\nIt works once, for 15 minutes. Don't show it to anyone.${process.stdin.isTTY ? " Press Enter to stop waiting." : ""}`);
		if (await until(async () => (await count(`SELECT count(*) AS n FROM passkey_asks WHERE hash = '${hash}'`)) === 0, 15)) console.log((await count(`SELECT count(*) AS n FROM passkeys WHERE created_at > strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-15 minutes')`)) > 0 ? "\nIt worked: you're signed in, and your passkey is made." : "\nThe code was replaced by a newer one.");
		else console.log("\nNot waiting any longer. For a new code: npm run online passkey");
	}
} else {
	const [text] = sql("time_zone.mjs", args);
	run("cf", ["d1", "query", env.ICHOR_D1_ID, "--sql", text], true);
	if (!dry) console.log(`The site is on the time of ${args[0]}.`);
}
