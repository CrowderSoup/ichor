// Gets the Blood packages that package.lock names, which a build doesn't do by itself. npm runs it before dev, build and
// test, and tools/online.mjs before a deploy. Once they are here it has nothing to do.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const root = join(import.meta.dirname, "..");
const env = { ...process.env, PATH: [process.env.PATH, join(process.env.HOME ?? "", ".blood/bin")].join(delimiter) };
const run = (command, args) => spawnSync(command, args, { cwd: root, env, encoding: "utf8" });

// Blood wants every member of the workspace to be there, and artery writes its own when it builds. On a first run
// that build stops where the packages are missing.
if (!existsSync(join(root, ".artery/worker"))) run(join(root, "node_modules/.bin/artery"), ["build"]);
const got = run(process.env.BLOOD ?? "blood", ["pkg", "fetch"]);
if (got.error) {
	console.error("Blood isn't installed, or this terminal can't find it. docs/quickstart.md, step 1, says how to get it.");
	process.exit(1);
}
if (got.status !== 0) {
	console.error(`${got.stdout}${got.stderr}`.trim());
	process.exit(1);
}
