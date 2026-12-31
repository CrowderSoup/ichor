import assert from "node:assert";
import test from "node:test";
import { FOR, guard, isForAnyone, keepFor, tidy } from "../host/edge.js";
import front from "../front/worker.js";

const get = (path, headers = {}, method = "GET") => new Request(`https://example.com${path}`, { method, headers });

test("pages are for anyone, whatever other sites' cookies say", () => {
	for (const p of ["/", "/blog/post/hello/", "/media/uploads/a.jpg", "/writing/?q=wasm", "/administration/"]) assert(isForAnyone(get(p)), p);
	assert(isForAnyone(get("/", { cookie: "cf_clearance=x; theme=dark" })));
	assert(isForAnyone(get("/", {}, "HEAD")));
});

test("what is one person's never comes from the cache", () => {
	for (const p of ["/admin", "/admin/", "/%61dmin/", "/mcp", "/micropub?q=config", "/indieauth/authorize", "/.well-known/oauth-authorization-server", "/?theme_preview=x", "/blog/post/a/?preview=x", "/%E0%A4%A"]) assert(!isForAnyone(get(p)), p);
	for (const cookie of ["ichor_session=x", "a=b; __Host-ichor_session=x", "__Host-ichor_visitor=x", "a=b;ichor_said=comment"]) assert(!isForAnyone(get("/", { cookie })), cookie);
	assert(!isForAnyone(get("/", { authorization: "Bearer x" })));
	assert(!isForAnyone(get("/", {}, "POST")));
});

test("links from newsletters are the same page", () => {
	assert.equal(tidy("https://example.com/a/?utm_source=x&page=2&fbclid=y").href, "https://example.com/a/?page=2");
	assert.equal(tidy("https://example.com/a/?q=a%20b").href, "https://example.com/a/?q=a%20b");
});

test("only what is for anyone is kept", () => {
	const kept = (path, status, given, anyone = true) => {
		const headers = new Headers(given);
		return [keepFor(path, status, headers, anyone), headers.get("cache-control"), headers.has("cloudflare-cdn-cache-control")];
	};
	assert.deepEqual(kept("/", 200, {}), [true, "public, max-age=0, must-revalidate", true]);
	assert.deepEqual(kept("/", 200, {}, false), [false, "private, no-cache", false]);
	assert.deepEqual(kept("/", 200, { "cache-control": "private, no-store" }), [false, "private, no-store", false]);
	assert.deepEqual(kept("/", 200, { "set-cookie": "a=b" }), [false, "private, no-store", false]);
	assert.deepEqual(kept("/", 200, { "set-cookie": "a=b", "cache-control": "public, max-age=9" }), [false, "private, no-store", false]);
	assert.deepEqual(kept("/", 500, {}), [false, "no-store", false]);
	assert.deepEqual(kept("/theme-files/3/static/a.css", 200, { "cache-control": "public, max-age=31536000, immutable" }), [true, "public, max-age=31536000, immutable", true]);
});

test("answers are guarded, and what they say themselves stays", () => {
	const headers = new Headers({ "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY" });
	guard(new URL("https://example.com/"), headers);
	assert.equal(headers.get("x-frame-options"), "DENY");
	assert.equal(headers.get("x-content-type-options"), "nosniff");
	assert(headers.has("strict-transport-security"));
	const plain = new Headers();
	guard(new URL("http://localhost:8787/"), plain);
	assert(!plain.has("strict-transport-security"));
});

/** The app behind it, which notes what it was asked and how. */
function behind(status = 200, given = {}) {
	const asked = [];
	const visits = [];
	const waiting = [];
	const env = {
		SITE: { fetch: async (request, options) => (asked.push([request, options]), new Response(status === 304 ? null : "page", { status, headers: given })) },
		VISITS: { note: async (visit) => visits.push(visit) },
	};
	const ask = async (request) => {
		const answer = await front.fetch(request, env, { waitUntil: (p) => waiting.push(p) });
		await Promise.all(waiting);
		return answer;
	};
	return { asked, visits, ask };
}

test("a reader's page is asked for without them, and the visit is counted with them", async () => {
	const { asked, visits, ask } = behind();
	await ask(get("/a/?utm_source=x", { cookie: "other=1", referer: "https://news.example/", "user-agent": "Firefox", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "cf-connecting-ip": "192.0.2.7", "x-forwarded-host": "evil.example" }));
	const [request, options] = asked[0];
	assert.equal(request.url, "https://example.com/a/");
	assert.equal(options.cf.cacheKey, "example.com/a/");
	assert.equal(request.headers.get(FOR), "anyone");
	for (const name of ["cookie", "referer", "x-forwarded-host"]) assert(!request.headers.has(name), name);
	assert.deepEqual(visits, [{ path: "/a/", status: 200, referrer: "https://news.example/", person: true, address: "192.0.2.7", country: "" }]);
});

test("the owner goes straight through, with their cookie", async () => {
	const { asked, ask } = behind();
	await ask(get("/", { cookie: "__Host-ichor_session=x", [FOR]: "anyone" }));
	const [request, options] = asked[0];
	assert.equal(request.headers.get(FOR), "one");
	assert.equal(request.headers.get("cookie"), "__Host-ichor_session=x");
	assert.deepEqual(options, { cache: "no-store", cf: { cacheKey: "one:/" } });
});

test("a form's body goes along", async () => {
	const { asked, ask } = behind();
	await ask(new Request("https://example.com/admin/login/", { method: "POST", body: "key=x" }));
	assert.equal(asked[0][0].method, "POST");
	assert.equal(await asked[0][0].text(), "key=x");
});

test("files, redirects and previews aren't visits, and a page the browser still has is", async () => {
	for (const [status, headers, path, n] of [[200, {}, "/static/a.css", 0], [301, {}, "/old/", 0], [200, { "x-ichor-uncounted": "1" }, "/", 0], [304, {}, "/", 1], [404, {}, "/nope/", 1]]) {
		const { visits, ask } = behind(status, headers);
		const answer = await ask(get(path));
		assert.equal(visits.length, n, `${status} ${path}`);
		assert(!answer.headers.has("x-ichor-uncounted"));
	}
});

test("the app's own addresses can't be reached", async () => {
	const { asked, ask } = behind();
	assert.equal((await ask(get("/_ichor/visit"))).status, 404);
	assert.equal(asked.length, 0);
});
