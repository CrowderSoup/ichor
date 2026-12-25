// The app has a request's whole body in memory before it can look at who sent it. So this looks first:
// what is large has to come from someone who is known here.

const FORM = 256 * 1024;
// A theme's file (MAX_FILE_BYTES in app/themes/bundle.blood), to an address that is only good for one.
const UPLOAD = 5 * 1024 * 1024;
// A push with many commits (MOST_HOOK_BYTES in app/collect/forges.blood), signed.
const HOOK = 5 * 1024 * 1024;

function mostFor(request) {
	const path = new URL(request.url).pathname;
	if (path.startsWith("/mcp/uploads/")) return UPLOAD + 1;
	const signed = request.headers.has("x-hub-signature-256") || request.headers.has("x-forgejo-signature") || request.headers.has("x-gitea-signature");
	return path === "/collect/forge" && signed ? HOOK + 1 : FORM;
}

async function hash(text) {
	const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
	return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Whether it comes with a session or a token that works. What that may do is still for the app to say. */
async function isKnown(request, env) {
	const now = "strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')";
	const session = /(?:^|;\s*)(?:__Host-)?ichor_session=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
	if (session && (await env.DB.prepare(`SELECT 1 FROM sessions WHERE hash = ? AND expires_at > ${now}`).bind(await hash(session)).first())) return true;
	const token = /^bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1]?.trim();
	return !!token && !!(await env.DB.prepare(`SELECT 1 FROM tokens WHERE hash = ? AND revoked = 0 AND (expires_at IS NULL OR expires_at > ${now})`).bind(await hash(token)).first());
}

/** The request, if its body isn't more than its sender may send, or null. */
export async function bounded(request, env) {
	if (!request.body) return request;
	const most = mostFor(request);
	const said = request.headers.get("content-length");
	const size = said === null ? Number.NaN : Number(said);
	// A body is never longer than it says.
	if (size <= most) return request;
	if (await isKnown(request, env)) return request;
	if (size > most) return null;
	const chunks = [];
	let read = 0;
	const reader = request.body.getReader();
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		read += value.length;
		if (read > most) {
			reader.cancel().catch(() => {});
			return null;
		}
		chunks.push(value);
	}
	return new Request(request.url, { method: request.method, headers: request.headers, body: await new Blob(chunks).arrayBuffer() });
}
