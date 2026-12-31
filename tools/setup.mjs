// Sets up a site, here or online, by asking a few questions: npm run setup
//
// It can be run again. What is there already is kept: an existing site's key, time zone and address aren't touched.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseEnv } from "node:util";
import { write } from "./local.mjs";
import { newLink } from "./passkey.mjs";

const root = join(import.meta.dirname, "..");
const settings = join(root, "deploy.env");
const localId = "00000000-0000-4000-8000-000000000000";
const env = { ...process.env, CI: undefined };
const say = (...lines) => console.log(lines.join("\n"));

function stop(message) {
	console.error(`\n${message}`);
	process.exit(1);
}
if (!process.stdin.isTTY) stop("The setup asks questions, so it needs a terminal. docs/deploy.md has the same steps by hand.");

async function ask(question, otherwise = "") {
	const lines = createInterface({ input: process.stdin, output: process.stdout });
	lines.on("SIGINT", () => stop("Stopped. Run `npm run setup` to go on from here."));
	try {
		return (await lines.question(`${question}${otherwise ? ` [${otherwise}]` : ""} `)).trim() || otherwise;
	} finally {
		lines.close();
	}
}
const yes = async (question, otherwise) => /^y/i.test(await ask(question, otherwise));

/** Shows what a command writes, and stops if it fails. */
function show(command, args) {
	const r = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
	if (r.status !== 0) stop("That didn't work. Once it's fixed, run `npm run setup` again: it goes on from here.");
}

function cf(...args) {
	const r = spawnSync(join(root, "node_modules/.bin/cf"), args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
	if (r.error) stop("Ichor's packages aren't here yet. Run `npm install` first.");
	let data = null;
	try {
		data = JSON.parse(r.stdout);
	} catch {}
	return { ok: r.status === 0, data, said: `${r.stdout}${r.stderr}`.trim() };
}
/** The answer of a command that has to work. */
function must(...args) {
	const r = cf(...args);
	if (!r.ok || r.data === null) stop(`Cloudflare didn't do this: cf ${args.slice(0, 3).join(" ")}\n${r.said.slice(0, 1500)}`);
	return r.data;
}

async function timeZone() {
	for (let guess = Intl.DateTimeFormat().resolvedOptions().timeZone; ; ) {
		const zone = await ask("Your time zone, like Europe/Berlin:", guess);
		try {
			return Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
		} catch {
			say("That isn't a time zone's name. They look like America/Denver.");
		}
	}
}
const saved = () => ask("Keep it in a password manager: it isn't shown again. Press Enter when you have it.");

async function here() {
	if (await fetch("http://localhost:8787/healthz").then(() => true, () => false)) stop("Something is running on localhost:8787 already. Stop it with Ctrl+C first.");
	if (existsSync(join(root, ".cloudflare/state"))) {
		say("", "There is a site on this computer already, so that one is started. `npm run owner-key` makes a new key if you lost it.");
		must("d1", "migrations", "apply", localId, "--local");
	} else {
		const zone = await timeZone();
		must("d1", "migrations", "apply", localId, "--local");
		show(process.execPath, ["tools/time_zone.mjs", zone]);
		show(process.execPath, ["tools/owner_key.mjs"]);
		await saved();
	}
	const { link, sql } = newLink("http://localhost:8787");
	await write(sql);
	say("", "Starting. The first time takes a minute or so. Then your browser opens this, where you make a passkey to sign in with:", "", `    ${link}`, "", "Ctrl+C stops the site, and `npm run dev` starts it again.", "");
	const site = spawn("npm", ["run", "--silent", "dev"], { cwd: root, env, stdio: "inherit" });
	site.on("close", (code) => process.exit(code ?? 0));
	while (!(await fetch("http://localhost:8787/healthz").then((r) => r.ok, () => false))) await new Promise((resolve) => setTimeout(resolve, 1000));
	// Without a browser there is still the link above.
	spawn(process.platform === "darwin" ? "open" : "xdg-open", [link], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

function set(name, value) {
	const text = readFileSync(settings, "utf8");
	const line = `${name}=${value}`;
	const at = new RegExp(`^${name}=.*$`, "m");
	writeFileSync(settings, at.test(text) ? text.replace(at, line) : `${text.trimEnd()}\n${line}\n`);
}

const places = {
	wnam: ["western North America", "gcp:us-west2"],
	enam: ["eastern North America", "gcp:us-east4"],
	weur: ["western Europe", "gcp:europe-west1"],
	eeur: ["eastern Europe", "gcp:europe-central2"],
	apac: ["Asia", "gcp:asia-southeast1"],
	oc: ["Oceania", "gcp:australia-southeast1"],
};
function near(zone) {
	const [part] = zone.split("/");
	if (part === "Asia") return "apac";
	if (part === "Australia" || part === "Pacific") return "oc";
	const january = new Date(Date.UTC(2026, 0, 1, 12));
	const hour = Number(new Intl.DateTimeFormat("en", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(january)) - 12;
	if (part === "America") return hour <= -7 ? "wnam" : "enam";
	return hour >= 2 ? "eeur" : "weur";
}

async function signIn() {
	const known = cf("auth", "whoami").data;
	let who = known;
	if (!who?.authenticated) {
		say("", "Cloudflare opens in your browser. Sign in there, and allow it.");
		show(join(root, "node_modules/.bin/cf"), ["auth", "login"]);
		who = must("auth", "whoami");
	}
	const accounts = who.accounts ?? [];
	if (accounts.length < 2) return "";
	say("", "Which Cloudflare account?", ...accounts.map((a, i) => `  ${i + 1}. ${a.name}`));
	for (;;) {
		const account = accounts[Number(await ask("Number:")) - 1];
		if (account) return account.id;
	}
}

/** A key for the bucket, which browsers need to send files straight to it. Only the owner can make one. */
async function storageKey(bucket) {
	const file = join(root, "secrets.json");
	const secrets = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
	if (secrets.STORAGE_KEY_ID && secrets.STORAGE_SECRET) return;
	say(
		"",
		"Your pictures go straight from your browser to R2, which needs a key. Make one in your browser:",
		"  1. Open  https://dash.cloudflare.com/?to=/:account/r2/api-tokens  and choose Create Account API token.",
		`  2. Permissions: Object Read & Write. Specify bucket: only ${bucket}. Then create it.`,
		"  3. It shows an Access Key ID and a Secret Access Key, once.",
		"",
	);
	const part = async (question, like) => {
		for (;;) {
			const text = await ask(question);
			if (!text || like.test(text)) return text;
			say("That doesn't look like one. Copy it again, or press Enter to do this later.");
		}
	};
	const id = await part("Access Key ID, or Enter to do this later:", /^[0-9a-f]{32}$/);
	const secret = id && (await part("Secret Access Key:", /^[0-9a-f]{64}$/));
	if (!secret) return say("Files can't be uploaded until then. Run `npm run setup` again when you have the key.");
	writeFileSync(file, `${JSON.stringify({ ...secrets, STORAGE_KEY_ID: id, STORAGE_SECRET: secret }, null, 2)}\n`, { mode: 0o600 });
	chmodSync(file, 0o600);
	const names = (parseEnv(readFileSync(settings, "utf8")).ICHOR_SECRETS ?? "").split(/[\s,]+/).filter(Boolean);
	set("ICHOR_SECRETS", `"${[...new Set([...names, "STORAGE_KEY_ID", "STORAGE_SECRET"])].join(" ")}"`);
}

/** A name that nothing on the account has, since a deploy replaces what has the same one. */
async function freeName() {
	const taken = new Set([...must("workers", "list", "--per-page", "100").map((w) => w.name), ...must("d1", "list").map((d) => d.name)]);
	let guess = "ichor";
	for (let i = 2; taken.has(guess); i++) guess = `ichor-${i}`;
	for (;;) {
		const name = await ask("A short name for the site on Cloudflare:", guess);
		if (!/^[a-z0-9]([a-z0-9-]{0,48}[a-z0-9])?$/.test(name)) say("Use small letters, digits and dashes.");
		else if (taken.has(name)) say(`Your account has something called ${name} already, which this would replace. Take another name.`);
		else return name;
	}
}

/** The owner's domain, if it is on this account and has nothing yet that a site would replace. */
async function domain() {
	const zones = must("zones", "list", "--per-page", "50");
	say("", "Do you have a domain for the site? It has to be on your Cloudflare account. You can also add it later.");
	if (zones.length) say(`On your account: ${zones.map((z) => z.name).join(", ")}`);
	for (;;) {
		const name = (await ask("The domain, or Enter for a free workers.dev address:")).toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
		if (!name) return "";
		const zone = zones.filter((z) => name === z.name || name.endsWith(`.${z.name}`)).sort((a, b) => b.name.length - a.name.length)[0];
		if (!zone) {
			say("That domain isn't on your account. docs/deploy.md, step 8, says how to add it. Press Enter to go on without it.");
			continue;
		}
		if (zone.status !== "active") {
			say(`Cloudflare says that ${zone.name} is ${zone.status}, not active yet. Press Enter to go on without it.`);
			continue;
		}
		const records = must("dns", "records", "list", "--zone", zone.id, "--name", name);
		if (records.some((r) => r.name === name && ["A", "AAAA", "CNAME"].includes(r.type))) {
			say(`${name} leads to something already, which a new site would replace. Pick another, or remove that first.`);
			continue;
		}
		return name;
	}
}

/** One number or text out of the site's database. */
const look = (id, sql) => must("d1", "query", id, "--sql", sql).flatMap((r) => r.results ?? [r])[0]?.x;

async function online() {
	let zone = "";
	const before = existsSync(settings) ? parseEnv(readFileSync(settings, "utf8")) : {};
	if (before.CLOUDFLARE_ACCOUNT_ID) env.CLOUDFLARE_ACCOUNT_ID = before.CLOUDFLARE_ACCOUNT_ID;
	if (before.ICHOR_D1_ID) {
		say("", `deploy.env has a site already, ${before.ICHOR_NAME || "ichor"}, so this brings that one up to date.`);
		if (!(await yes("Go on?", "Y"))) return;
		if (!cf("auth", "whoami").data?.authenticated) await signIn();
	} else {
		say(
			"",
			"Two things to do first, in your browser. Ichor itself is free; Cloudflare costs about $5 a month.",
			"  1. Make an account, if you have none:  https://dash.cloudflare.com/sign-up",
			"  2. Get the Workers Paid plan:          https://dash.cloudflare.com/?to=/:account/workers/plans",
			"",
		);
		await ask("Press Enter when that's done.");
		const account = await signIn();
		if (account) env.CLOUDFLARE_ACCOUNT_ID = account;
		while (!cf("r2", "buckets", "list").ok) {
			say("", "Your pictures go in R2, which has to be turned on once:  https://dash.cloudflare.com/?to=/:account/r2/overview");
			await ask("Press Enter when that's done.");
		}
		say("");
		const name = await freeName();
		zone = await timeZone();
		let place = near(zone);
		say("", "Where should it run? Best is close to you.", ...Object.entries(places).map(([key, [label]]) => `  ${key.padEnd(5)} ${label}`));
		do place = await ask("Place:", place in places ? place : near(zone));
		while (!(place in places));
		const at = await domain();

		say("", `This makes a database (${name}), a place for files (${name}-files) and a Worker (${name}) on your account,`, `and puts Ichor at ${at ? `https://${at}` : "a workers.dev address"}.`);
		if (!(await yes("Go on?", "Y"))) return say("Nothing was made.");
		if (!existsSync(settings)) copyFileSync(join(root, "deploy.env.sample"), settings);
		const made = must("d1", "create", "--name", name, "--primary-location-hint", place);
		set("ICHOR_NAME", name);
		set("ICHOR_D1_ID", made.uuid);
		set("ICHOR_PLACEMENT", places[place][1]);
		set("ICHOR_DOMAINS", at);
		if (account) set("CLOUDFLARE_ACCOUNT_ID", account);
	}

	const site = parseEnv(readFileSync(settings, "utf8"));
	const name = site.ICHOR_NAME || "ichor";
	const bucket = `${name}-files`;
	const { buckets } = must("r2", "buckets", "list", "--name-contains", bucket);
	if (!buckets.some((b) => b.name === bucket)) {
		const hint = Object.keys(places).find((p) => places[p][1] === site.ICHOR_PLACEMENT);
		must("r2", "buckets", "create", "--name", bucket, ...(hint ? ["--location-hint", hint] : []));
	}
	await storageKey(bucket);
	say("", "Building Ichor and putting it online. This takes a minute or two.", "");
	show(process.execPath, ["tools/online.mjs", "deploy"]);

	const domains = (site.ICHOR_DOMAINS ?? "").split(/[\s,]+/).filter(Boolean);
	const address = domains.length ? `https://${domains[0]}` : must("workers", "get", name).subdomain.url;
	if (look(site.ICHOR_D1_ID, "SELECT site_url AS x FROM site") === "") must("d1", "query", site.ICHOR_D1_ID, "--sql", `UPDATE site SET site_url = '${address.replaceAll("'", "''")}'`);
	say("");
	let key = "";
	if (look(site.ICHOR_D1_ID, "SELECT count(*) AS x FROM owner_key") === 0) {
		show(process.execPath, ["tools/online.mjs", "time-zone", zone || (await timeZone())]);
		say("");
		// First, because a new key signs everyone out. It shows after the passkey.
		const made = spawnSync(process.execPath, ["tools/online.mjs", "owner-key"], { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
		if (made.status !== 0) stop("That didn't work. Once it's fixed, run `npm run setup` again: it goes on from here.");
		key = made.stdout.trim();
	}
	if (look(site.ICHOR_D1_ID, `SELECT count(*) AS x FROM passkeys WHERE host = '${new URL(address).hostname}'`) === 0) {
		// Whatever becomes of this one, the key has to show after it. Ctrl+C only stops the waiting.
		const go_on = () => {};
		process.on("SIGINT", go_on);
		spawnSync(process.execPath, ["tools/online.mjs", "passkey"], { cwd: root, env, stdio: "inherit" });
		process.off("SIGINT", go_on);
	}
	if (key) {
		say("", "And a key, for a day when you have no passkey at hand.", key);
		await saved();
	}
	say(
		"",
		`Your site is at ${address}`,
		`Sign in at       ${address}/admin/`,
		"",
		"Keep copies of deploy.env and secrets.json somewhere safe.",
		"What to do next: https://ichorproject.com/page/first-hour/",
	);
}

say("", "Where do you want your site?", "  1. On this computer, to try it. Free, and only you can see it.", "  2. Online, on your own Cloudflare account.");
let where = "";
while (!["1", "2"].includes(where)) where = await ask("1 or 2:", "1");
await (where === "1" ? here() : online());
