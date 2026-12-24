// The Worker: Artery's, plus what it has no way to do yet. That is work after a response and once
// a minute, and care with requests to addresses that strangers give us.
import app from "./build/worker.js";
import { isPublic } from "./public_address.js";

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

/** Does waiting work, one piece per call, so that each gets a fresh start. */
async function work(env, ctx, { most, spare = false }) {
	for (let i = 0; i < most; i++) {
		const request = new Request(`https://ichor.internal/_ichor/work${spare ? "?spare=1" : ""}`, { method: "POST" });
		const response = await app.fetch(request, env, ctx);
		if (response.status !== 200 || (await response.text()) !== "more") return;
	}
}

// Files and what machines call, which nobody reads. The admin isn't counted either.
const UNCOUNTED = ["/admin", "/analytics", "/mcp", "/strava/webhook", "/collect/", "/static/", "/media/", "/theme-files/", "/healthz", "/cdn-cgi/"];

/** Tells the app that someone came by. What goes wrong with that is only logged: the page is out. */
async function visited(request, path, status, env, ctx) {
	try {
		const headers = request.headers;
		try {
			path = decodeURIComponent(path);
		} catch {}
		const body = JSON.stringify({
			path,
			status,
			referrer: headers.get("referer") ?? "",
			agent: headers.get("user-agent") ?? "",
			address: headers.get("cf-connecting-ip") ?? "",
			country: request.cf?.country ?? "",
		});
		await app.fetch(new Request("https://ichor.internal/_ichor/visit", { method: "POST", body }), env, ctx);
	} catch (error) {
		console.error("visit not counted:", error);
	}
}

// What a page shows where a picture isn't there anymore. Browsers show a picture that comes with a 404,
// and everything else that asks still hears that there is none.
async function lostPicture(request, env, ctx) {
	const picture = await app.fetch(new Request(new URL("/static/lost-picture.svg", request.url)), env, ctx);
	return new Response(picture.body, { status: 404, headers: { "content-type": "image/svg+xml", "cache-control": "no-store" } });
}

export default {
	async fetch(request, env, ctx) {
		pretend = env.PRETEND ?? "";
		const path = new URL(request.url).pathname;
		if (path.startsWith("/_ichor/")) return new Response("Not Found\n", { status: 404 });
		const response = await app.fetch(request, env, ctx);
		if (response.status === 404 && path.startsWith("/media/") && request.headers.get("sec-fetch-dest") === "image") return lostPicture(request, env, ctx);
		const uncounted = response.headers.has("x-ichor-uncounted");
		// The page that a redirect leads to is the visit.
		if (!uncounted && (response.status < 300 || response.status >= 400) && !UNCOUNTED.some((start) => path.startsWith(start))) {
			ctx.waitUntil(visited(request, path, response.status, env, ctx));
		}
		const more = response.headers.has("x-ichor-work");
		if (!uncounted && !more) return response;
		if (more) ctx.waitUntil(work(env, ctx, { most: 10 }));
		const out = new Response(response.body, response);
		out.headers.delete("x-ichor-work");
		out.headers.delete("x-ichor-uncounted");
		return out;
	},
	async scheduled(_event, env, ctx) {
		pretend = env.PRETEND ?? "";
		await work(env, ctx, { most: 20, spare: true });
	},
};
