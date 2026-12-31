// Runs near the reader, in front of the app, which runs near its database. It counts the visit and
// lets Cloudflare answer from its cache when that has the page. Only without one does the app run.
//
// This is an extra: without it the site works the same, only slower. See docs/configuration.md.
import { FOR, isForAnyone, tidy } from "../host/edge.js";
import { isCounted, visitOf } from "../host/visit.js";

/** Whether a browser still has the very page that is about to be sent to it. */
function hasIt(asked, etag) {
	const bare = (x) => x.trim().replace(/^W\//, "");
	return !!asked && !!etag && asked.split(",").some((x) => bare(x) === bare(etag));
}

export default {
	async fetch(request, env, ctx) {
		const path = new URL(request.url).pathname;
		if (path.startsWith("/_ichor/")) return new Response("Not Found\n", { status: 404 });
		const anyone = isForAnyone(request);
		const headers = new Headers(request.headers);
		headers.set(FOR, anyone ? "anyone" : "one");
		let answer;
		if (anyone) {
			// What is kept for everyone is made without knowing who asked first.
			for (const name of ["if-none-match", "if-modified-since", "cookie", "referer", "x-forwarded-host", "x-host", "x-original-url", "x-rewrite-url", "forwarded"]) headers.delete(name);
			const url = tidy(request.url);
			answer = await env.SITE.fetch(new Request(url, { method: request.method, headers, redirect: "manual" }), { cf: { cacheKey: `${url.host}${url.pathname}${url.search}` } });
		} else {
			// Never kept, and with a name that nothing kept has, so that this can't be answered with everyone's page.
			answer = await env.SITE.fetch(new Request(request, { headers, redirect: "manual" }), { cache: "no-store", cf: { cacheKey: `one:${path}` } });
		}
		const uncounted = answer.headers.has("x-ichor-uncounted");
		// A browser that still has the page saw it as well.
		const status = answer.status === 304 ? 200 : answer.status;
		if (!uncounted && isCounted(request, path, status)) {
			ctx.waitUntil(env.VISITS.note(visitOf(request, path, status)).catch((error) => console.error("visit not counted:", error)));
		}
		if (anyone && answer.status === 200 && hasIt(request.headers.get("if-none-match"), answer.headers.get("etag"))) {
			ctx.waitUntil(answer.body?.cancel() ?? Promise.resolve());
			const headers = new Headers(answer.headers);
			for (const name of ["content-length", "content-type", "content-encoding", "x-ichor-uncounted"]) headers.delete(name);
			return new Response(null, { status: 304, headers });
		}
		if (!uncounted) return answer;
		const out = new Response(answer.body, answer);
		out.headers.delete("x-ichor-uncounted");
		return out;
	},
};
