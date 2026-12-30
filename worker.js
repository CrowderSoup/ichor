// The Worker: blood-web's with D1 and R2 (packages/cf_host), plus what is Ichor's own. That is work after a response and once
// a minute, and care with requests to addresses that strangers give us.
import { WorkerEntrypoint } from "cloudflare:workers";
import app from "./build/worker.js";
import { FOR, guard, isForAnyone, keepFor } from "./edge.js";
import { isPublic } from "./public_address.js";
import { readAhead } from "./read_ahead.js";
import { bounded } from "./size.js";
import { isFlood, isCounted, visitOf } from "./visit.js";

const MAX_BYTES = 2_000_000;
const TIMEOUT = 10_000;
const HOPS = 5;
const send = globalThis.fetch;
/** Only for checks: where every request goes instead, so that none leaves this machine. */
let pretend = "";

async function start(response, most) {
	const chunks = [];
	let size = 0;
	if (response.body) {
		const reader = response.body.getReader();
		while (size < most) {
			const { done, value } = await reader.read();
			if (done) break;
			chunks.push(value.subarray(0, most - size));
			size += value.length;
		}
		if (size >= most) reader.cancel().catch(() => {});
	}
	return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

// Every request the app makes goes through here: public addresses only, at each redirect too, ten
// seconds at most, and the first 2 MB unless x-ichor-most says otherwise. x-ichor-url says where it
// ended up.
globalThis.fetch = async (input, init = {}) => {
	let url = new URL(input);
	let { method = "GET", body } = init;
	const headers = new Headers(init.headers);
	const most = Number(headers.get("x-ichor-most")) || MAX_BYTES;
	headers.delete("x-ichor-most");
	const signal = AbortSignal.timeout(TIMEOUT);
	for (let hop = 0; hop <= HOPS; hop++) {
		const here = pretend && url.origin === pretend;
		if (!here && !isPublic(url)) throw new Error("refused: not a public address");
		if (pretend) headers.set("x-query", url.search);
		const response = await send(pretend && !here ? `${pretend}/${url.hostname}${url.pathname}` : url, { method, headers, body, redirect: "manual", signal });
		const to = response.headers.get("location");
		if ([301, 302, 303, 307, 308].includes(response.status) && to) {
			await response.body?.cancel();
			const next = new URL(to, url);
			// What is in a form is for the site that was asked. Only the same one, now with https, gets it too.
			if (body && response.status >= 307 && next.origin !== url.origin && !(next.hostname === url.hostname && next.protocol === "https:")) throw new Error("refused: the answer sends a form to another site");
			if (next.origin !== url.origin) headers.delete("authorization");
			if (response.status < 307 && method !== "GET") {
				method = "GET";
				body = undefined;
				headers.delete("content-type");
			}
			url = next;
			continue;
		}
		let bytes = await start(response, most);
		const out = new Headers(response.headers);
		for (const name of ["content-encoding", "content-length", "set-cookie"]) out.delete(name);
		const charset = /charset="?([\w-]+)/i.exec(out.get("content-type") ?? "")?.[1];
		if (charset && !/^utf-?8$/i.test(charset)) {
			try {
				bytes = new TextEncoder().encode(new TextDecoder(charset).decode(bytes));
			} catch {}
		}
		out.set("x-ichor-url", url.href);
		return new Response([204, 205, 304].includes(response.status) ? null : bytes, { status: response.status, headers: out });
	}
	throw new Error("too many redirects");
};

// Cloudflare takes only so many of these in a minute, so changes that come together share one, and one
// that is refused is tried again. If all fail, pages are ten minutes behind at worst.
let purging = null;
let again = false;

/** Has Cloudflare forget the pages it keeps, because one of them may have changed. */
function purge(ctx) {
	if (!ctx.cache?.purge) return;
	again = true;
	purging ??= (async () => {
		for (let tries = 0; again && tries < 3; tries++) {
			if (tries > 0) await new Promise((done) => setTimeout(done, 12_500));
			again = false;
			try {
				const result = await ctx.cache.purge({ purgeEverything: true });
				if (result?.success === false) again = true;
			} catch (error) {
				again = true;
				console.error("pages not purged:", error);
			}
		}
	})().finally(() => {
		purging = null;
	});
	ctx.waitUntil(purging);
}

/** Does waiting work, one piece per call, so that each gets a fresh start. */
async function work(env, ctx, { most, spare = false }) {
	let changed = false;
	try {
		for (let i = 0; i < most; i++) {
			const request = new Request(`https://ichor.internal/_ichor/work${spare ? "?spare=1" : ""}`, { method: "POST" });
			const db = await readAhead(request, env);
			const response = await app.fetch(request, db.env, ctx);
			changed ||= db.changed();
			// One piece that fails says nothing about the next.
			if (response.status === 200 && (await response.text()) !== "more") return;
		}
	} finally {
		if (changed) purge(ctx);
	}
}

/** Tells the app that someone came by. What goes wrong with that is only logged: the page is out. */
async function visited(visit, env, ctx) {
	if (isFlood(visit.address)) return;
	try {
		await app.fetch(new Request("https://ichor.internal/_ichor/visit", { method: "POST", body: JSON.stringify(visit) }), env, ctx);
	} catch (error) {
		console.error("visit not counted:", error);
	}
}

/** For the Worker in front (front/worker.js), which sees the readers that this one doesn't. Nothing else can reach it. */
export class Visits extends WorkerEntrypoint {
	async note(visit) {
		await visited(visit, this.env, this.ctx);
	}
}

// What a page shows where a picture isn't there anymore. Browsers show a picture that comes with a 404,
// and everyone else hears from the status that there is none.
async function lostPicture(request, env, ctx) {
	const picture = await app.fetch(new Request(new URL("/static/lost-picture.svg", request.url)), env, ctx);
	return new Response(picture.body, { status: 404, headers: { "content-type": "image/svg+xml", "cache-control": "no-store" } });
}

async function answer(request, env, ctx) {
	const url = new URL(request.url);
	const path = url.pathname;
	if (path.startsWith("/_ichor/")) return new Response("Not Found\n", { status: 404 });
	// Whoever pretends to be the one in front only goes uncounted.
	const front = request.headers.get(FOR);
	request = await bounded(request, env);
	if (!request) return new Response("That is too large.\n", { status: 413 });
	const anyone = isForAnyone(request);
	const db = await readAhead(request, env, { page: request.method === "GET" && !/^\/(static|media|theme-files|healthz)(\/|$)/.test(path), anyone });
	const response = await app.fetch(request, db.env, ctx);
	if (response.status < 400) ctx.waitUntil(db.learn());
	if (db.changed()) purge(ctx);
	// With a picture's name it doesn't matter who asks: Cloudflare would keep what a crawler got, and give it to browsers.
	const isPicture = /\.(png|jpe?g|gif|webp|avif)$/i.test(path) || request.headers.get("sec-fetch-dest") === "image";
	if (response.status === 404 && path.startsWith("/media/") && isPicture) return lostPicture(request, env, ctx);
	const uncounted = response.headers.has("x-ichor-uncounted");
	if (!front && !uncounted && isCounted(request, path, response.status)) ctx.waitUntil(visited(visitOf(request, path, response.status), env, ctx));
	// Plugins may show something else after a change.
	if (response.headers.has("x-ichor-work") || db.changed()) ctx.waitUntil(work(env, ctx, { most: 10 }));
	const headers = new Headers(response.headers);
	headers.delete("x-ichor-work");
	if (!front) headers.delete("x-ichor-uncounted");
	guard(url, headers);
	const kept = keepFor(path, response.status, headers, anyone && front === "anyone");
	let body = response.body;
	// So that a browser that has the page already isn't sent it again.
	if (kept && response.status === 200 && !headers.has("etag") && body) {
		body = await response.arrayBuffer();
		const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", body)).slice(0, 12);
		headers.set("etag", `"${[...hash].map((b) => b.toString(16).padStart(2, "0")).join("")}"`);
	}
	return new Response(body, { status: response.status, headers });
}

export default {
	async fetch(request, env, ctx) {
		pretend = env.PRETEND ?? "";
		return answer(request, env, ctx);
	},
	async scheduled(_event, env, ctx) {
		pretend = env.PRETEND ?? "";
		await work(env, ctx, { most: 20, spare: true });
	},
};
