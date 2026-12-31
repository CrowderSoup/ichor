/** Whether an address can be on the public internet. Cloudflare can't reach private ones anyway. */
export function isPublic(url) {
	if (url.protocol !== "http:" && url.protocol !== "https:") return false;
	if (url.username || url.password) return false;
	const host = url.hostname.toLowerCase().replace(/\.$/, "");
	if (host.startsWith("[")) {
		// An address like [::ffff:7f00:1] can hide a private IPv4 one, so only plain global ones pass.
		return /^\[[23][0-9a-f]{3}:/.test(host) && !/^\[(2001:0?:|2001:db8:|2002:)/.test(host);
	}
	const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
	if (v4) {
		const [a, b, c] = v4.slice(1).map(Number);
		return !(
			a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) ||
			(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113)
		);
	}
	return host.includes(".") && !/\.(localhost|local|internal|intranet|lan|home\.arpa)$/.test(host);
}
