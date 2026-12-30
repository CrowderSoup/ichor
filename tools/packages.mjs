// Gets the Blood packages that package.lock names, which a build doesn't do by itself. npm runs it before dev, build and
// test, and tools/online.mjs before a deploy. Once they are here it has nothing to do.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

const root = join(import.meta.dirname, "..");
const env = { ...process.env, PATH: [process.env.PATH, join(process.env.HOME ?? "", ".blood/bin")].join(delimiter) };
const run = (command, args) => spawnSync(command, args, { cwd: root, env, encoding: "utf8" });

// Psychoscript runs the connectors. Blood can't fetch it, because its workspace isn't at the root of its repository.
const PSYCHOSCRIPT = "aebf7d674d4c1467d543d125d1b00e3827797ac8";
const home = join(root, "packages/psychoscript");
const mark = join(home, "commit");
if (!existsSync(mark) || readFileSync(mark, "utf8") !== PSYCHOSCRIPT) {
	const temp = mkdtempSync(join(root, "packages/.psychoscript-"));
	try {
		// Git checks what it gets against the commit's hash.
		for (const args of [["init", "-q"], ["fetch", "-q", "--depth=1", "https://github.com/anomalyco/psychoscript.git", PSYCHOSCRIPT], ["checkout", "-q", PSYCHOSCRIPT, "--", "blood/psychoscript", "LICENSE"]]) {
			const done = spawnSync("git", ["-C", temp, ...args], { encoding: "utf8" });
			if (done.status !== 0) throw new Error(done.error?.message ?? done.stderr.trim());
		}
		rmSync(home, { recursive: true, force: true });
		const from = join(temp, "blood/psychoscript");
		cpSync(join(from, "src"), join(home, "src"), { recursive: true, filter: (f) => !f.endsWith("_tests.blood") });
		// In its own workspace regex is a folder. Here it is the one that comes with Blood.
		const manifest = readFileSync(join(from, "package.blood"), "utf8").replace('name: "regex",', 'name: "regex", source: .Blood,');
		writeFileSync(join(home, "package.blood"), manifest);
		cpSync(join(temp, "LICENSE"), join(home, "LICENSE"));
		writeFileSync(mark, PSYCHOSCRIPT);
	} catch (error) {
		console.error(`Couldn't get Psychoscript: ${error.message}`);
		process.exitCode = 1;
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

if (process.exitCode) process.exit();

const got = run(process.env.BLOOD ?? "blood", ["pkg", "fetch"]);
if (got.error) {
	console.error("Blood isn't installed, or this terminal can't find it. docs/quickstart.md, step 1, says how to get it.");
	process.exit(1);
}
if (got.status !== 0) {
	console.error(`${got.stdout}${got.stderr}`.trim());
	process.exit(1);
}
