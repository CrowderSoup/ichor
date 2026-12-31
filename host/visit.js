// What counts as a visit, for whichever Worker sees the reader.

// Files and what machines call, which nobody reads. The admin isn't counted either.
const UNCOUNTED = ["/admin", "/analytics", "/mcp", "/strava/webhook", "/collect/", "/static/", "/media/", "/theme-files/", "/healthz", "/cdn-cgi/"];

/** The page that a redirect leads to is the visit. One that a browser only gets ahead of time isn't seen yet. */
export const isCounted = (request, path, status) => (status < 300 || status >= 400) && !UNCOUNTED.some((start) => path.startsWith(start)) && !/prefetch/i.test(request.headers.get("sec-purpose") ?? "");

/**
 * Whether a browser opened this as a page of its own, which every one says since 2023. There is no list of bots
 * here that gets old: whatever doesn't say so isn't counted as a person. A bot that lies about it, or that runs a real
 * browser, still is, unless it is too fast (app/site/visits.blood).
 */
const isPerson = (headers) => headers.get("sec-fetch-mode") === "navigate" && headers.get("sec-fetch-dest") === "document";

const MOST_A_MINUTE = 60;
let minute = 0;
const seen = new Map();

/** Whether one address asks for so much that it isn't even written down any more. This machine only knows what it saw itself. */
export function isFlood(address, now = Date.now()) {
	if (!address) return false;
	const at = Math.floor(now / 60_000);
	if (at !== minute || seen.size > 10_000) seen.clear();
	minute = at;
	const count = (seen.get(address) ?? 0) + 1;
	seen.set(address, count);
	return count > MOST_A_MINUTE;
}

export function visitOf(request, path, status) {
	const headers = request.headers;
	try {
		path = decodeURIComponent(path);
	} catch {}
	return {
		path,
		status,
		referrer: headers.get("referer") ?? "",
		person: isPerson(headers),
		address: headers.get("cf-connecting-ip") ?? "",
		country: request.cf?.country ?? "",
	};
}
