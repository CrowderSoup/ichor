import assert from "node:assert/strict";
import { test } from "node:test";
import { isCounted, isFlood, visitOf } from "../host/visit.js";

test("one address is only counted so often in a minute", () => {
	const at = 1_800_000_000_000;
	const counted = (address, now) => Array.from({ length: 100 }, () => isFlood(address, now)).filter((flood) => !flood).length;
	assert.equal(counted("a", at), 60);
	assert.equal(counted("b", at), 60);
	assert.equal(counted("a", at + 60_000), 60);
	assert.equal(counted("", at), 100);
});

const open = (headers) => new Request("https://example.com/a/", { headers });

test("only a browser that opened the page is a person, whatever it calls itself", () => {
	const isPerson = (headers) => visitOf(open(headers), "/a/", 200).person;
	assert.equal(isPerson({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }), true);
	assert.equal(isPerson({ "user-agent": "Mozilla/5.0 (X11; Linux) Firefox/140" }), false);
	assert.equal(isPerson({ "sec-fetch-mode": "no-cors", "sec-fetch-dest": "document" }), false);
	assert.equal(isPerson({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }), false);
	assert(!JSON.stringify(visitOf(open({ "user-agent": "Firefox" }), "/a/", 200)).includes("Firefox"));
});

test("a page that is only fetched ahead of time isn't a visit yet", () => {
	assert(isCounted(open({}), "/a/", 200));
	assert(!isCounted(open({ "sec-purpose": "prefetch" }), "/a/", 200));
	assert(!isCounted(open({ "sec-purpose": "prefetch;prerender" }), "/a/", 200));
	assert(!isCounted(open({}), "/a/", 301));
	assert(!isCounted(open({}), "/admin/", 200));
});
