// A link that makes a passkey and signs in with it, once, within 15 minutes. It replaces the one before.
//
//     npm run passkey             for the local Ichor (stop `npm run dev` first)
//     npm run online passkey      for the one that is online, with a code to scan
import { createHash, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { renderUnicodeCompact } from "uqr";
import { write } from "./local.mjs";

/** The database only gets the link's hash. */
export function newLink(address) {
	const code = randomBytes(18).toString("base64url");
	const hash = createHash("sha256").update(code).digest("hex");
	return {
		link: `${address}/admin/passkey/?code=${code}`,
		hash,
		sql: ["DELETE FROM passkey_asks WHERE what = 'link' OR link <> ''", `INSERT INTO passkey_asks (hash, what, expires_at) VALUES ('${hash}', 'link', strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '+15 minutes'))`],
	};
}

/** The link as a code, black on white whatever the terminal's colours are. */
export function drawn(link) {
	return renderUnicodeCompact(link, { border: 2 })
		.split("\n")
		.map((line) => (process.stdout.isTTY ? `  \x1b[38;5;231;48;5;16m${line}\x1b[0m` : `  ${line}`))
		.join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { link, sql } = newLink("http://localhost:8787");
	await write(sql);
	console.log(`Start the site with \`npm run dev\`, and open this on this computer within 15 minutes:\n\n    ${link}\n`);
}
