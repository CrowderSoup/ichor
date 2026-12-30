// The projects plugin's own judgement (plugins/projects/plugin.js), which needs no site.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const code = readFileSync(join(import.meta.dirname, "../plugins/projects/plugin.js"), "utf8");
const { parseRepo, suffixOf, isEarly, isNoise, plainOf, monday, repoFacts, commitFrom } = new Function(`${code}\nreturn { parseRepo, suffixOf, isEarly, isNoise, plainOf, monday, repoFacts, commitFrom };`)();

test("what someone types for a repo", () => {
	const own = "https://git.example.com";
	for (const [typed, forge, repo] of [["me/soup", "github", "me/soup"], ["github.com/me/soup.git", "github", "me/soup"], ["git@git.example.com:me/soup.git", "forgejo", "me/soup"], ["https://git.example.com/me/soup/src/branch/main", "forgejo", "me/soup"], ["https://gitlab.com/me/x/", "", ""]]) {
		const found = parseRepo(typed, own);
		assert.deepEqual([found?.forge, found?.repo], [forge, repo], typed);
	}
	for (const bad of ["", "soup", "not a repo", "https://github.com/me", "https://github.com/me/..", "ftp://github.com/a/b", "https://me:pw@github.com/a/b"]) assert.equal(parseRepo(bad, own), null, bad);
	// Without a Forgejo its address is only an address.
	assert.equal(parseRepo("https://git.example.com/me/soup", "").forge, "");
});

test("which tags are versions", () => {
	for (const x of ["v1.2", "1.2.3", "v2.0.0-rc.1", "2026.12.1", "v1.0b2", "V1.0+build"]) assert.notEqual(suffixOf(x), null, x);
	for (const x of ["latest", "v1", "deploy-2026-12-01", "20261201", "v1.2-", "v1.2 x", "", "v"]) assert.equal(suffixOf(x), null, x);
	for (const x of ["v2.0.0-rc.1", "v1.0b2", "1.0.dev3"]) assert(isEarly(suffixOf(x)), x);
	assert(!isEarly(suffixOf("v1.0+build")));
});

test("noise among commits", () => {
	for (const s of ["", " ", "Merge pull request #1 from x/y", "Merge branch 'main'", "merge main into dev", "Merge remote-tracking branch 'x'", "fixup! x", "squash! y", "WIP", "wip...", "Bump a from 1 to 2", "chore(x)!: bump a from 1 to 2 in /b", "chore(deps): x", "build(deps-dev)!: y"]) assert(isNoise(s), s);
	for (const s of ["Merge the two lists", "Merge branching logic", "Wipe the cache", "Bump the version", "feat: bump it", "fix(dep): x", "a b: bump a from 1 to 2"]) assert(!isNoise(s), s);
});

test("a card's text, and small facts", () => {
	assert.equal(plainOf("# It *does* [things](https://a.example) `x`"), "It does things x");
	assert.equal([...plainOf("x".repeat(300))].length, 200);
	assert.deepEqual(["2026-12-28", "2026-12-30", "2027-01-03"].map(monday), ["2026-12-28", "2026-12-28", "2026-12-28"]);
	// Only a clear "public" counts as public.
	for (const said of [{}, { private: true }, { private: false, internal: true }, { private: false, visibility: "limited" }]) assert(repoFacts(said).private);
	assert(!repoFacts({ private: false, visibility: "public" }).private);
	assert.equal(commitFrom("0".repeat(40), "x", "2026-12-01T00:00:00Z", ""), null);
	assert.deepEqual(commitFrom("a".repeat(40), "One\n\nTwo", "2026-12-01T01:00:00+01:00", "javascript:x"), { sha: "a".repeat(40), subject: "One", at: "2026-12-01T00:00:00.000Z", url: "" });
});
