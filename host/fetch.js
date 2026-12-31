// Care with requests to addresses that strangers give us. blood-web asks other sites with the global fetch, and this is it.
import { tookIn } from "./app.js";
import { isPublic } from "./public_address.js";

const MAX_BYTES = 2_000_000;
const TIMEOUT = 10_000;
const HOPS = 5;
const send = globalThis.fetch;
let pretend = "";

/** Only for checks: where every request goes instead, so that none leaves this machine. */
export function pretendAt(address) {
	pretend = address;
}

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
		tookIn(bytes.length);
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
