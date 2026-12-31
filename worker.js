// The Worker: the app (host/app.js), plus what is around it. That is work after a response and once
// a minute, and care with requests to addresses that strangers give us.
import { WorkerEntrypoint } from "cloudflare:workers";
import { app, background } from "./build/worker.js";
import { FOR, guard, isForAnyone, keepFor } from "./host/edge.js";
import { pretendAt } from "./host/fetch.js";
import { readAhead } from "./read_ahead.js";
import { bounded } from "./host/size.js";
import { isFlood, isCounted, visitOf } from "./host/visit.js";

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
			const response = await background(request, db.env, ctx);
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
		await app(new Request("https://ichor.internal/_ichor/visit", { method: "POST", body: JSON.stringify(visit) }), env, ctx);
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
	const picture = await app(new Request(new URL("/static/lost-picture.svg", request.url)), env, ctx);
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
	const response = await app(request, db.env, ctx);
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
		pretendAt(env.PRETEND ?? "");
		return answer(request, env, ctx);
	},
	async scheduled(_event, env, ctx) {
		pretendAt(env.PRETEND ?? "");
		await work(env, ctx, { most: 20, spare: true });
	},
};
