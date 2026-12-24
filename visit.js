// What counts as a visit, for whichever Worker sees the reader.

// Files and what machines call, which nobody reads. The admin isn't counted either.
const UNCOUNTED = ["/admin", "/analytics", "/mcp", "/strava/webhook", "/collect/", "/static/", "/media/", "/theme-files/", "/healthz", "/cdn-cgi/"];

/** The page that a redirect leads to is the visit. */
export const isCounted = (path, status) => (status < 300 || status >= 400) && !UNCOUNTED.some((start) => path.startsWith(start));

const MOST_A_MINUTE = 60;
let minute = 0;
const seen = new Map();

/** Whether one address asks for more pages than a person reads. This machine only knows what it saw itself. */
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
		agent: headers.get("user-agent") ?? "",
		address: headers.get("cf-connecting-ip") ?? "",
		country: request.cf?.country ?? "",
	};
}
