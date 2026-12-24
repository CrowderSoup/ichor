// What counts as a visit, for whichever Worker sees the reader.

// Files and what machines call, which nobody reads. The admin isn't counted either.
const UNCOUNTED = ["/admin", "/analytics", "/mcp", "/strava/webhook", "/collect/", "/static/", "/media/", "/theme-files/", "/healthz", "/cdn-cgi/"];

/** The page that a redirect leads to is the visit. */
export const isCounted = (path, status) => (status < 300 || status >= 400) && !UNCOUNTED.some((start) => path.startsWith(start));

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
