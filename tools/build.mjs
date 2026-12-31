// Builds the Worker's module and the browser's into build/, and starts or deploys it with cf:
//
//     node tools/build.mjs            build/app.wasm and build/public/
//     node tools/build.mjs dev        and serves it, building again when a .blood file changes
//     node tools/build.mjs deploy     and puts it online; what follows goes to cf
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

const root = join(import.meta.dirname, "..");
const build = join(root, "build");
const env = { ...process.env, PATH: [process.env.PATH, join(process.env.HOME ?? "", ".blood/bin")].join(delimiter) };
const [what = "", ...args] = process.argv.slice(2);

const run = (command, given, options = {}) =>
	new Promise((resolve) => {
		const child = spawn(command, given, { cwd: root, env, stdio: "inherit", ...options });
		child.on("error", (error) => (console.error(`Couldn't run ${command}: ${error.message}`), resolve(1)));
		child.on("close", (code) => resolve(code ?? 1));
	});

/** Replaces a file only if it changed, so that cf reloads once. Whether it did. */
function put(name, bytes) {
	const file = join(build, name);
	if (existsSync(file) && readFileSync(file).equals(bytes)) return false;
	writeFileSync(`${file}.new`, bytes);
	renameSync(`${file}.new`, file);
	return true;
}

/** The module that a package makes, or null. */
async function module(name, ...options) {
	const made = join(build, `${name}.${process.pid}.tmp`);
	try {
		if ((await run(process.env.BLOOD ?? "blood", ["build", name, "--target", "wasm32-unknown-unknown", "--emit", "cdylib", ...options, "-o", made])) !== 0) return null;
		return readFileSync(made);
	} finally {
		rmSync(made, { force: true });
	}
}

/** The islands and blood-web's scripts, in a folder that is named after what is in it. So a browser can keep them for good. */
function publish(islands) {
	const scripts = join(root, "host/islands");
	const files = [["islands.wasm", islands], ...readdirSync(scripts).filter((name) => name.endsWith(".js")).sort().map((name) => [name, readFileSync(join(scripts, name))])];
	const hash = createHash("sha256");
	for (const [name, bytes] of files) hash.update(`${name} ${bytes.length} `).update(bytes);
	const version = hash.digest("hex").slice(0, 16);
	const all = join(build, "public/islands");
	mkdirSync(join(all, version), { recursive: true });
	for (const [name, bytes] of files) put(`public/islands/${version}/${name}`, bytes);
	put("public/_headers", Buffer.from("/islands/*\n  Cache-Control: public, max-age=31536000, immutable\n"));
	// cloudflare.config.ts tells the app which one it is. cf only reads that again when it is newer itself.
	if (put("islands.json", Buffer.from(JSON.stringify({ at: `/islands/${version}/` }))) && what === "dev") utimesSync(join(root, "cloudflare.config.ts"), new Date(), new Date());
	for (const old of readdirSync(all)) if (old !== version) rmSync(join(all, old), { recursive: true });
}

async function make() {
	mkdirSync(build, { recursive: true });
	const app = await module("ichor_worker");
	const islands = app && (await module("ichor_browser", "--opt", "z", "--lto", "full"));
	if (!islands) return false;
	put("app.wasm", app);
	publish(islands);
	return true;
}

/** When the newest of the sources was written, and how many there are. */
function stamp() {
	const files = ["app", "packages"].flatMap((folder) => readdirSync(join(root, folder), { recursive: true }).filter((f) => /\.(blood|js)$/.test(f)).map((f) => join(root, folder, f)));
	return `${files.length} ${Math.max(...files.map((f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0))}`;
}

if (!["", "dev", "deploy"].includes(what)) {
	console.error("Usage: node tools/build.mjs [dev | deploy]");
	process.exit(1);
}
let last = stamp();
if (!(await make())) process.exit(1);
if (what) {
	const served = run(join(root, "node_modules/.bin/cf"), [what, ...args]);
	if (what === "dev") {
		let busy = false;
		setInterval(async () => {
			const now = stamp();
			if (busy || now === last) return;
			busy = true;
			last = now;
			console.error((await make()) ? "Built again." : "That didn't build, so the last one that did is still running.");
			busy = false;
		}, 300).unref();
	}
	process.exitCode = await served;
}
