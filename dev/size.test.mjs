import assert from "node:assert";
import test from "node:test";
import { bounded } from "../host/size.js";

const known = (yes) => ({ DB: { prepare: () => ({ bind: () => ({ first: async () => (yes ? { 1: 1 } : null) }) }) } });
const post = (path, size, headers = {}, stated = true) => new Request(`https://example.com${path}`, { method: "POST", body: new Uint8Array(size), headers: { ...(stated ? { "content-length": String(size) } : {}), ...headers } });

test("a stranger can send a form, and nothing large", async () => {
	assert(await bounded(post("/webmention", 1000), known(false)));
	for (const stated of [true, false]) assert.equal(await bounded(post("/nothing", 300_000, {}, stated), known(false)), null);
	for (const headers of [{ authorization: "Bearer made-up" }, { cookie: "__Host-ichor_session=made-up" }]) assert.equal(await bounded(post("/micropub/media", 300_000, headers), known(false)), null);
});

test("what doesn't say how large it is arrives whole", async () => {
	const it = await bounded(post("/webmention", 200_000, {}, false), known(false));
	assert.equal((await it.arrayBuffer()).byteLength, 200_000);
	assert.equal(it.method, "POST");
});

test("who is known here can send more", async () => {
	assert(await bounded(post("/micropub/media", 9_000_000, { authorization: "Bearer x" }), known(true)));
	assert(await bounded(post("/admin/files/upload/", 9_000_000, { cookie: "a=b; __Host-ichor_session=x" }), known(true)));
	assert.equal(await bounded(post("/micropub/media", 300_000), known(true)), null);
});

test("a signed push and a theme's file can be five megabytes", async () => {
	assert(await bounded(post("/mcp/uploads/x", 5_000_000), known(false)));
	assert(await bounded(post("/collect/forge", 5_000_000, { "x-hub-signature-256": "sha256=x" }), known(false)));
	assert.equal(await bounded(post("/collect/forge", 5_000_000), known(false)), null);
	assert.equal(await bounded(post("/mcp/uploads/x", 6_000_000), known(false)), null);
});
