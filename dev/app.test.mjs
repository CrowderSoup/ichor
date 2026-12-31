import assert from "node:assert";
import test, { mock } from "node:test";
import { appOf, tookIn } from "../host/app.js";

/** blood-web's Worker, as far as a crash goes: everyone who is in the same instance is stopped by it, and it says so. */
function pretend() {
	const made = [];
	const create = () => {
		let dead = false;
		const worker = {
			seen: [],
			async fetch(request) {
				const path = new URL(request.url).pathname;
				worker.seen.push(path);
				if (path === "/never") return new Promise(() => {});
				await new Promise((done) => setTimeout(done, path === "/crash" ? 5 : 10));
				if (dead) throw new Error("blood-worker: WASM instance retired after trap");
				if (path === "/crash") {
					dead = true;
					throw new WebAssembly.RuntimeError("unreachable");
				}
				return new Response(path);
			},
		};
		made.push(worker);
		return worker;
	};
	return { made, app: appOf(null, create) };
}
const ask = (app, path, options) => app(new Request(`https://example.com${path}`, options), {}, {});
mock.method(console, "error", () => {});

test("requests share one instance", async () => {
	const { made, app } = pretend();
	const answers = await Promise.all(["/a", "/b", "/c"].map((path) => ask(app, path)));
	assert.deepEqual(await Promise.all(answers.map((r) => r.text())), ["/a", "/b", "/c"]);
	assert.equal(made.length, 1);
});

test("one that crashes fails alone: whoever was reading next to it is answered by a new instance", async () => {
	const { made, app } = pretend();
	const [read, crashed] = await Promise.all([ask(app, "/a"), ask(app, "/crash")]);
	assert.equal(read.status, 200);
	assert.equal(await read.text(), "/a");
	assert.equal(crashed.status, 500);
	assert.equal((await ask(app, "/b")).status, 200);
	assert.deepEqual(made.map((w) => w.seen), [["/a", "/crash"], ["/a", "/b"]]);
});

test("what writes isn't done twice, because it may have been done already", async () => {
	const { made, app } = pretend();
	const [wrote] = await Promise.all([ask(app, "/a", { method: "POST", body: "x" }), ask(app, "/crash")]);
	assert.equal(wrote.status, 500);
	assert.equal(made.length, 1);
});

test("nor is signing in, whose code works only once, or a page of the owner", async () => {
	for (const [path, headers] of [["/indieauth/callback?code=x", {}], ["/strava/auth/callback/?code=x", {}], ["/bluesky/auth/callback/?code=x", { cookie: "__Host-ichor_session=x" }], ["/admin/", {}]]) {
		const { made, app } = pretend();
		const [stopped] = await Promise.all([ask(app, path, { headers }), ask(app, "/crash")]);
		assert.equal(stopped.status, 500, path);
		assert.equal(made.length, 1, path);
	}
});

test("a new instance after something large, and after many who went away", async () => {
	const { made, app } = pretend();
	await ask(app, "/a");
	tookIn(1000);
	await ask(app, "/a");
	assert.equal(made.length, 1);
	tookIn(12_000_000);
	await ask(app, "/a");
	assert.equal(made.length, 2);
	for (let i = 0; i < 60; i++) ask(app, "/never");
	await ask(app, "/a");
	assert.equal(made.length, 3);
});
