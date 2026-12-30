// Works on the Ichor that is online, with what deploy.env says:
//
//     npm run deploy                                   new tables, then the program
//     npm run online owner-key                         a new key to sign in with, shown once
//     npm run online time-zone America/Denver
//     npm run online load <export folder>              replaces its content; it asks first
//
// `-- --dry-run` after any of them but load shows what would be run, and changes nothing.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

const root = join(import.meta.dirname, "..");
const [what, ...rest] = process.argv.slice(2);
const dry = rest.includes("--dry-run");
const args = rest.filter((a) => a !== "--dry-run");

function stop(message) {
	console.error(message);
	process.exit(1);
}

if (!["deploy", "owner-key", "time-zone", "load"].includes(what)) stop("Usage: npm run deploy, npm run online owner-key, npm run online time-zone <zone>, or npm run online load <folder>");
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
	const missing = names.filter((n) => !secrets[n]);
	if (missing.length) console.error(`Note: secrets.json has no value for ${missing.join(", ")}. That only works if this site already has one from an earlier deploy.`);
	if (!dry && spawnSync(process.execPath, [join(root, "tools/packages.mjs")], { stdio: "inherit" }).status !== 0) process.exit(1);
	// Without a terminal to ask in, cf applies them right away.
	run("cf", ["d1", "migrations", "apply", env.ICHOR_D1_ID], true);
	if (!dry) console.log("The database is up to date.");
	run("node", ["tools/build.mjs", "deploy", ...(existsSync(file) ? ["--secrets-file", "secrets.json"] : []), ...args]);
	// After the site, because it is bound to it.
	if ((env.ICHOR_DOMAINS ?? "").trim()) {
		const front = `${env.ICHOR_NAME || "ichor"}-front`;
		if (env.ICHOR_FRONT !== "off") {
			// cf only looks for wrangler in the folder itself. As a workspace of npm it would do without this, but then cf
			// refuses to run in the main folder.
			const own = join(root, "front/node_modules");
			if (!existsSync(join(own, "wrangler"))) {
				mkdirSync(own, { recursive: true });
				symlinkSync(join(root, "node_modules/wrangler"), join(own, "wrangler"), "junction");
			}
			run("cf", ["deploy"], false, join(root, "front"));
		} else console.log(`ICHOR_FRONT is off. If ${front} is still online from before, take it away with: npx wrangler delete --name ${front}`);
	}
} else if (what === "owner-key") {
	const [text, told] = sql("owner_key.mjs");
	run("cf", ["d1", "query", env.ICHOR_D1_ID, "--sql", text], true);
	if (!dry) console.log(told);
} else if (what === "load") {
	if (dry) stop("Loading has no dry run. It shows what is there and asks before it replaces anything.");
	process.exitCode = spawnSync(process.execPath, [join(root, "tools/load.mjs"), ...args, "--remote"], { env, stdio: "inherit" }).status ?? 1;
} else {
	const [text] = sql("time_zone.mjs", args);
	run("cf", ["d1", "query", env.ICHOR_D1_ID, "--sql", text], true);
	if (!dry) console.log(`The site is on the time of ${args[0]}.`);
}
