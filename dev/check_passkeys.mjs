// Check passkeys against someone who tries to get in without one: with a passkey of its own making, which can lie about anything.
// That a real browser can use them is in check_islands.mjs.
//
//     node dev/check_passkeys.mjs [http://localhost:8787]        (in the folder of a running site)
import crypto from "node:crypto";
import { globSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { newLink } from "../tools/passkey.mjs";

const BASE = process.argv[2] || "http://localhost:8787";
const db = globSync(".cloudflare/state/**/*.sqlite")
	.filter((file) => !file.includes("metadata"))
	.map((file) => new DatabaseSync(file, { timeout: 20000 }))
	.find((one) => one.prepare("SELECT 1 FROM sqlite_master WHERE name = 'passkeys'").get());
let passed = 0;
const check = (what, ok, seen) => {
	if (!ok) {
		console.log(`FAILED: ${what}`, seen ?? "");
		process.exit(1);
	}
	passed += 1;
};
const one = (sql, ...given) => db.prepare(sql).get(...given);
const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest();

const get = async (path, cookie = "") => {
	const r = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" });
	return { status: r.status, text: await r.text(), headers: r.headers };
};
const post = async (path, form, { cookie = "", from = "same-origin" } = {}) => {
	const r = await fetch(BASE + path, { method: "POST", body: new URLSearchParams(form), headers: { cookie, "Sec-Fetch-Site": from }, redirect: "manual" });
	const text = await r.text();
	return { status: r.status, text, headers: r.headers, cookie: (r.headers.getSetCookie().find((c) => c.startsWith("ichor_session=")) ?? "").split(";")[0] };
};
/** What a page asks the browser for. */
const challengeOf = (page) => /"challenge":"([\w-]+)"/.exec(Buffer.from(/data-bw-props="([0-9a-f]+)"/.exec(page.text)?.[1] ?? "", "hex").toString("latin1"))?.[1];
const isIn = async (cookie) => (await get("/admin/", cookie)).status === 200;

/** A passkey. `lies` replace what an honest one would say. */
function device() {
	const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
	const jwk = publicKey.export({ format: "jwk" });
	const id = crypto.randomBytes(16);
	const cose = Buffer.concat([Buffer.from("a5010203262001215820", "hex"), Buffer.from(jwk.x, "base64url"), Buffer.from("225820", "hex"), Buffer.from(jwk.y, "base64url")]);
	let uses = 0;
	const client = (type, challenge, origin = BASE) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
	const data = (flags, count, host = "localhost", more = Buffer.alloc(0)) => Buffer.concat([sha(host), Buffer.from([flags, 0, 0, 0, count]), more]);
	return {
		id: b64(id),
		make(challenge, lies = {}) {
			const auth = data(lies.flags ?? 0x45, 0, lies.host, Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]));
			const attestation = Buffer.concat([Buffer.from("a363666d74646e6f6e656761747453746d74a0686175746844617461", "hex"), Buffer.from([0x58, auth.length]), auth]);
			return JSON.stringify({ id: b64(id), rawId: b64(id), type: "public-key", response: { clientDataJSON: b64(client("webauthn.create", challenge, lies.origin)), attestationObject: b64(attestation), transports: ["internal"] } });
		},
		use(challenge, lies = {}) {
			const said = client(lies.type ?? "webauthn.get", challenge, lies.origin);
			const auth = data(lies.flags ?? 0x05, lies.uses ?? ++uses, lies.host);
			const signature = crypto.sign("sha256", Buffer.concat([auth, sha(said)]), lies.key ?? privateKey);
			if (lies.bend) signature[signature.length - 1] ^= 1;
			return JSON.stringify({ id: lies.id ?? b64(id), rawId: lies.id ?? b64(id), type: "public-key", response: { clientDataJSON: b64(said), authenticatorData: b64(auth), signature: b64(signature), userHandle: b64("owner") } });
		},
	};
}
const link = () => {
	const made = newLink("");
	for (const sql of made.sql) db.exec(sql);
	return made.link;
};

// --- The link
const phone = device();
check("without passkeys the sign-in page has no button", !(await get("/admin/login/")).text.includes("data-bw-island"));
for (const bad of ["/admin/passkey/", "/admin/passkey/?code=", "/admin/passkey/?code=nope"]) check(`${bad} is over`, (await get(bad)).status === 403 && !challengeOf(await get(bad)));
const first = link();
const second = link();
check("a new link replaces the one before", (await get(first)).status === 403);
let page = await get(second);
check("the link opens", page.status === 200 && challengeOf(page), page.text);
check("and nobody else hears of it or frames it", page.headers.get("referrer-policy") === "no-referrer" && page.headers.get("x-frame-options") === "DENY" && page.headers.get("cache-control")?.includes("no-store"), [...page.headers]);
check("the link's code isn't stored", !JSON.stringify(db.prepare("SELECT * FROM passkey_asks").all()).includes(second.split("=")[1]));
check("looking doesn't use it up", (await get(second)).status === 200);
check("another site can't send one", (await post("/admin/passkey/", { answer: phone.make(challengeOf(page)) }, { from: "cross-site" })).status === 403);
const refusedMake = async (what, lies) => {
	const r = await post("/admin/passkey/", { answer: phone.make(challengeOf(await get(second)), lies) });
	check(`${what} isn't taken`, r.status === 403 && !r.cookie && !one("SELECT 1 FROM passkeys"), r.text);
};
await refusedMake("a passkey of another site", { origin: "https://evil.example" });
await refusedMake("one for another host", { host: "evil.example" });
await refusedMake("one that nobody unlocked", { flags: 0x41 });
check("nor one that nobody asked for", (await post("/admin/passkey/", { answer: phone.make(b64(crypto.randomBytes(32))) })).status === 403);
check("nor something else", (await post("/admin/passkey/", { answer: "{}" })).status === 403);
const [one_, two_] = [challengeOf(await get(second)), challengeOf(await get(second))];
const late = challengeOf(await get(second));
const both = await Promise.all([post("/admin/passkey/", { answer: phone.make(one_) }), post("/admin/passkey/", { answer: device().make(two_) })]);
check("of two at once one gets in", both.map((r) => r.status).sort().join() === "200,403" && one("SELECT count(*) AS n FROM passkeys").n === 1, both.map((r) => r.text));
check("and the link is over", (await get(second)).status === 403 && (await post("/admin/passkey/", { answer: device().make(late) })).status === 403);
db.exec("DELETE FROM passkeys");

page = await get(link());
const made = await post("/admin/passkey/", { answer: phone.make(challengeOf(page)) });
check("a passkey is made, and signs in", made.status === 200 && JSON.parse(made.text).go === "/admin/" && (await isIn(made.cookie)), made.text);
const old = link();
const waits = challengeOf(await get(old));
db.exec("UPDATE passkey_asks SET expires_at = '2020-01-01T00:00:00.000+00:00' WHERE what = 'link'");
check("a link that is too old is over", (await get(old)).status === 403);
check("also for who had it open", (await post("/admin/passkey/", { answer: device().make(waits) })).status === 403);

// --- Signing in
const asked = async () => challengeOf(await get("/admin/login/"));
const enter = (answer, more = {}) => post("/admin/login/passkey/", { answer, ...more });
let challenge = await asked();
let answer = phone.use(challenge);
let r = await enter(answer, { next: "/blog/" });
check("it signs in, and goes on", r.status === 200 && JSON.parse(r.text).go === "/blog/" && (await isIn(r.cookie)), r.text);
const session = r.cookie;
check("the cookie itself isn't stored", !one("SELECT 1 FROM sessions WHERE hash = ?", session.split("=")[1]));
check("the same answer doesn't work twice", (await enter(answer)).status === 403);
check("nor a new one to the same question", (await enter(phone.use(challenge))).status === 403);
check("nor one to a question of its own", (await enter(phone.use(b64(crypto.randomBytes(32))))).status === 403);
const stranger = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
for (const [what, lies] of Object.entries({
	"another key": { key: stranger }, "a bent signature": { bend: true }, "another site's answer": { origin: "https://evil.example" }, "another host's": { host: "evil.example" },
	"one that nobody unlocked": { flags: 0x01 }, "one for making a passkey": { type: "webauthn.create" }, "a copy, by its count": { uses: 1 }, "an unknown passkey": { id: b64(crypto.randomBytes(16)) },
})) {
	r = await enter(phone.use(await asked(), lies));
	check(`${what} is refused`, r.status === 403 && !r.cookie, r.text);
}
check("another site can't sign someone in", (await post("/admin/login/passkey/", { answer: phone.use(await asked()) }, { from: "cross-site" })).status === 403);
challenge = await asked();
db.exec("UPDATE passkey_asks SET expires_at = '2020-01-01T00:00:00.000+00:00'");
check("an old question is over", (await enter(phone.use(challenge))).status === 403);
answer = phone.use(await asked());
const race = await Promise.all([enter(answer), enter(answer), enter(answer)]);
check("sent three times at once, it works once", race.filter((x) => x.cookie).length === 1, race.map((x) => x.text));
for (const bad of ["//evil.example/", "https://evil.example/", "/\\evil.example"]) check(`it doesn't go on to ${bad}`, JSON.parse((await enter(phone.use(await asked()), { next: bad })).text).go === "/");

// --- The owner's list
check("a stranger can't see the list", (await get("/admin/site/passkeys/")).status === 302);
page = await get("/admin/site/passkeys/", session);
check("the owner can", page.status === 200 && challengeOf(page), page.text.slice(0, 300));
const laptop = device();
check("what the owner asked for isn't for a stranger", (await post("/admin/passkey/", { answer: laptop.make(challengeOf(page)) })).status === 403);
r = await post("/admin/passkey/", { answer: laptop.make(challengeOf(await get("/admin/site/passkeys/", session))) }, { cookie: session });
check("the owner adds one", r.status === 200 && JSON.parse(r.text).go === "/admin/site/passkeys/" && one("SELECT count(*) AS n FROM passkeys").n === 2, r.text);
check("a question for making one isn't for signing in", (await enter(phone.use(challengeOf(await get("/admin/site/passkeys/", session))))).status === 403);
const byLaptop = (await enter(laptop.use(await asked()))).cookie;
const byKey = (await post("/admin/login/", { key: "local-owner-key" })).cookie;
check("the key still signs in", await isIn(byKey));
const id = one("SELECT id FROM passkeys WHERE credential = ?", phone.id).id;
await post(`/admin/site/passkeys/${id}/`, { name: "Pocket <b>" }, { cookie: byLaptop });
check("one gets a name", (await get("/admin/site/passkeys/", byLaptop)).text.includes("Pocket &lt;b&gt;"));
await post(`/admin/site/passkeys/${id}/remove/`, {}, { cookie: byLaptop });
check("a passkey that was removed signs out who came in with it", !one("SELECT 1 FROM passkeys WHERE id = ?", id) && !(await isIn(session)) && !(await isIn(made.cookie)));
check("and nobody else", (await isIn(byLaptop)) && (await isIn(byKey)));
check("and doesn't sign in any more", (await enter(phone.use(await asked()))).status === 403);
db.exec("UPDATE passkeys SET host = 'old.example'");
check("one from another address isn't offered", !(await get("/admin/login/")).text.includes("data-bw-island"));
check("the list says where it works", (await get("/admin/site/passkeys/", byKey)).text.includes("only works at old.example"));
console.log(`${passed} checks passed`);
