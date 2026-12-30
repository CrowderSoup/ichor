// Builds the Worker's module into build/, and starts or deploys it with cf:
//
//     node tools/build.mjs            build/app.wasm and build/worker.js
//     node tools/build.mjs dev        and serves it, building again when a .blood file changes
//     node tools/build.mjs deploy     and puts it online; what follows goes to cf
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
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

/** Replaces a file only if it changed, so that cf reloads once. */
function put(name, bytes) {
	const file = join(build, name);
	if (existsSync(file) && readFileSync(file).equals(bytes)) return;
	writeFileSync(`${file}.new`, bytes);
	renameSync(`${file}.new`, file);
}

async function make() {
	mkdirSync(build, { recursive: true });
	const made = join(build, `app.${process.pid}.tmp`);
	try {
		if ((await run(process.env.BLOOD ?? "blood", ["build", "ichor_worker", "--target", "wasm32-unknown-unknown", "--emit", "cdylib", "-o", made])) !== 0) return false;
		put("app.wasm", readFileSync(made));
	} finally {
		rmSync(made, { force: true });
	}
	// Next to the module, so that build/ has everything.
	for (const name of ["cloudflare.js", "blood-worker.js"]) put(name, readFileSync(join(root, "packages/cf_host", name)));
	put("worker.js", Buffer.from('// Written by tools/build.mjs.\nimport app from "./app.wasm";\nimport { cloudflare } from "./cloudflare.js";\n\nexport default { fetch: cloudflare(app) };\n'));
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
