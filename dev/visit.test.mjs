import assert from "node:assert/strict";
import { test } from "node:test";
import { isFlood } from "../visit.js";

test("one address is only counted so often in a minute", () => {
	const at = 1_800_000_000_000;
	const counted = (address, now) => Array.from({ length: 100 }, () => isFlood(address, now)).filter((flood) => !flood).length;
	assert.equal(counted("a", at), 60);
	assert.equal(counted("b", at), 60);
	assert.equal(counted("a", at + 60_000), 60);
	assert.equal(counted("", at), 100);
});
