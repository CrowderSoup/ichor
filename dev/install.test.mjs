import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

test("the checksums are those of the Blood that is used", () => {
	const version = /\d+\.\d+\.\d+/.exec(read("workspace.blood"))[0];
	const names = read("tools/blood.sha256").trim().split("\n").map((line) => /^[0-9a-f]{64}  (.+)$/.exec(line)[1]);
	assert.deepEqual(names.sort(), ["install.sh", "linux-arm64.tar.gz", "linux-x86_64.tar.gz", "macos-arm64.tar.gz"].map((end) => `blood-${version}-${end}`), "run: sh tools/pin-blood.sh");
});

test("the installer downloads nothing without a checksum", () => {
	const lines = read("install.sh").split("\n").filter((line) => /\b(curl|wget)\b/.test(line) && !line.startsWith("#"));
	assert.equal(lines.filter((line) => !line.includes("apt-get install")).length, 1);
});
