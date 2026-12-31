// What the Worker in front (front/worker.js) and the app agree on: which answers are the same for
// everyone, and for how long Cloudflare may keep them near its readers.

/** How the one in front says that an answer goes to anyone ("anyone") or to one person ("one"). */
export const FOR = "x-ichor-for";

// For the owner, for apps, and for what machines call. These never come from the cache.
const NEVER = ["/admin", "/analytics", "/collect", "/indieauth", "/mastodon", "/mcp", "/micropub", "/microsub", "/strava", "/webmention", "/.well-known", "/_ichor", "/healthz", "/cdn-cgi"];
const isUnder = (path, start) => path === start || path.startsWith(`${start}/`);

// What newsletters and networks add to links. No page looks at them, and each would be a page of its own.
const TRACKING = /^(utm_\w+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|twclid|igshid|igsh|mc_cid|mc_eid|_hsenc|_hsmi|ref_src)$/i;

/** Whether everyone who sends this gets the same answer. Other sites' cookies don't matter here, Ichor's own do. */
export function isForAnyone(request) {
	if (request.method !== "GET" && request.method !== "HEAD") return false;
	const headers = request.headers;
	if (headers.has("authorization") || headers.has("upgrade")) return false;
	if (/(^|[;\s])(__Host-)?ichor_/.test(headers.get("cookie") ?? "")) return false;
	const url = new URL(request.url);
	let path = url.pathname;
	try {
		path = decodeURIComponent(path);
	} catch {
		return false;
	}
	if (NEVER.some((start) => isUnder(path, start) || isUnder(url.pathname, start))) return false;
	return !url.searchParams.has("theme_preview") && !url.searchParams.has("preview");
}

/** The address without what only says where a link was found. */
export function tidy(address) {
	const url = new URL(address);
	const extra = [...url.searchParams.keys()].filter((name) => TRACKING.test(name));
	for (const name of extra) url.searchParams.delete(name);
	return url;
}

// Fresh for ten minutes, and gone at once when something changes (see worker.js). Whoever comes after
// those ten minutes still gets what is there, while a new one is made for the next.
const PAGE = "public, max-age=600, stale-while-revalidate=86400, stale-if-error=86400";
const FILE = "public, max-age=2592000";
const LOST = "public, max-age=60";

/** The headers that say how long an answer keeps. An answer that said so itself is left alone. */
export function keepFor(path, status, headers, anyone) {
	if (headers.has("set-cookie")) {
		if (!/no-store|private/.test(headers.get("cache-control") ?? "")) headers.set("cache-control", "private, no-store");
		return false;
	}
	const said = headers.get("cache-control");
	if (said && /no-store|private/.test(said)) return false;
	if (!anyone) {
		if (!said) headers.set("cache-control", "private, no-cache");
		return false;
	}
	const known = [200, 301, 302, 307, 308, 404, 410].includes(status);
	if (!known) {
		headers.set("cache-control", "no-store");
		return false;
	}
	const isFile = path.startsWith("/media/") || path.startsWith("/theme-files/") || path.startsWith("/static/");
	headers.set("cloudflare-cdn-cache-control", status === 404 || status === 410 ? LOST : isFile ? FILE : PAGE);
	// Browsers ask each time, and hear in a moment whether theirs is still right.
	if (!said) headers.set("cache-control", "public, max-age=0, must-revalidate");
	return true;
}

/** What every answer says to browsers, unless it says something else itself. */
export function guard(url, headers) {
	const add = (name, value) => headers.has(name) || headers.set(name, value);
	add("x-content-type-options", "nosniff");
	add("referrer-policy", "strict-origin-when-cross-origin");
	if (/^text\/html/i.test(headers.get("content-type") ?? "")) add("x-frame-options", "SAMEORIGIN");
	if (url.protocol === "https:") add("strict-transport-security", "max-age=15552000");
}
