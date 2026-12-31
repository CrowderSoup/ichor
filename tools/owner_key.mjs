// Makes the key that the owner signs in with, and shows it once:
//
//     node tools/owner_key.mjs          sets it for the local Ichor (stop `npm run dev` first)
//     node tools/owner_key.mjs --sql    writes the SQL that sets it, for a database elsewhere
//
// It replaces the old key and signs every browser out.
import { createHash, randomBytes } from "node:crypto";
import { write } from "./local.mjs";

const key = randomBytes(24).toString("base64url");
const hash = createHash("sha256").update(key).digest("hex");
const sql = [
	`INSERT OR REPLACE INTO owner_key VALUES (1, '${hash}', strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`,
	"DELETE FROM sessions",
];
if (process.argv.includes("--sql")) {
	console.log(`${sql.join(";\n")};`);
} else {
	await write(sql);
}
console.error(`The owner's key, which isn't kept anywhere:\n\n    ${key}\n`);
