// Check the app without a connection, in a real Chrome: what opens, and what goes out afterwards.
//
//     node dev/check_offline.mjs [http://localhost:8787]        (while `npm run dev` runs)
//
// It goes offline by talking to the site through a proxy that stops answering.
import { spawn } from "node:child_process";
import http from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SITE = new URL(process.argv[2] || "http://localhost:8787");
const SHOTS = process.env.SHOTS;
let passed = 0;
const check = (what, ok, seen) => {
	if (!ok) {
		console.log(`FAILED: ${what}`, seen ?? "");
		stop(1);
	}
	passed += 1;
};
const nap = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let isDown = false;
const seen = [];
const sockets = new Set();
const proxy = http.createServer((request, response) => {
	if (isDown) return request.destroy();
	if (request.method === "POST") seen.push(request.url);
	const onward = http.request({ host: SITE.hostname, port: SITE.port, path: request.url, method: request.method, headers: request.headers }, (answer) => {
		response.writeHead(answer.statusCode, answer.headers);
		answer.pipe(response);
	});
	onward.on("error", () => request.destroy());
	request.pipe(onward);
});
proxy.on("connection", (socket) => {
	if (isDown) return socket.destroy();
	sockets.add(socket);
	socket.on("close", () => sockets.delete(socket));
});
await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const BASE = `http://localhost:${proxy.address().port}`;
const setDown = async (down) => {
	isDown = down;
	if (down) sockets.forEach((socket) => socket.destroy());
	await send("Network.emulateNetworkConditions", { offline: down, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
};

const profile = mkdtempSync(join(tmpdir(), "ichor-offline-"));
const chrome = spawn(process.env.CHROME || "google-chrome-stable", ["--headless=new", "--remote-debugging-port=9378", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
const stop = (code) => {
	chrome.kill();
	proxy.close();
	setTimeout(() => {
		rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
		process.exit(code);
	}, 500);
	if (code) throw new Error("stopped");
};
let target;
for (let i = 0; i < 60 && !target; i++) {
	await nap(250);
	target = await fetch("http://127.0.0.1:9378/json").then((r) => r.json()).then((all) => all.find((one) => one.type === "page"), () => null);
}
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => (socket.onopen = resolve));
let last = 0;
const answers = {};
const problems = [];
socket.onmessage = ({ data }) => {
	const said = JSON.parse(data);
	if (said.method === "Runtime.exceptionThrown") problems.push(said.params.exceptionDetails.exception?.description?.slice(0, 300));
	if (said.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true });
	answers[said.id]?.(said.result ?? said.error);
};
const send = (method, params = {}) => new Promise((resolve) => ((answers[++last] = resolve), socket.send(JSON.stringify({ id: last, method, params }))));
const run = async (code) => {
	const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
	return exceptionDetails ? `ERROR ${exceptionDetails.exception?.description}` : result?.value;
};
const go = async (path) => {
	await send("Page.navigate", { url: BASE + path });
	for (let i = 0; i < 80; i++) {
		await nap(100);
		if ((await run("return document.readyState + location.href")) !== undefined && String(await run("return document.readyState")) === "complete") break;
	}
	await nap(500);
};
const until = async (code, ms = 12000) => {
	let value;
	for (const end = Date.now() + ms; Date.now() < end; await nap(200)) if ((value = await run(code)) && !String(value).startsWith("ERROR")) return value;
	return value;
};
const shot = async (name) => SHOTS && writeFileSync(join(SHOTS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
const main = "return document.querySelector('.wb-main, .wb-sheet').innerText";
const waiting = "return (await ichorOutbox.all()).length";
for (const domain of ["Page", "Runtime", "Network"]) await send(`${domain}.enable`);
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

// Signing in, and the app that comes with it
await go("/admin/login/");
await run("document.getElementById('key').value = 'local-owner-key'; document.querySelector('form').submit()");
await nap(1500);
await go("/admin/");
check("the worker looks after the admin", (await run("return (await navigator.serviceWorker.ready).scope")) === `${BASE}/admin/`);
const manifest = await send("Page.getAppManifest");
check("it can be installed", !manifest.errors?.length && manifest.url.includes("ichor.webmanifest"), manifest.errors);
const installable = await send("Page.getInstallabilityErrors");
check("Chrome has no objection", !installable.installabilityErrors?.filter((error) => error.errorId !== "in-incognito").length, JSON.stringify(installable));
const wanted = ["/admin/offline/", "/admin/pages/new/", "/admin/posts/new/", "/admin/reader/", "/admin/reader/kept/"];
const pages = await until(`const keys = (await (await caches.open("ichor-pages")).keys()).map((r) => new URL(r.url).pathname); return ${JSON.stringify(wanted)}.every((path) => keys.includes(path)) && keys.join(" ")`, 20000);
check("pages are saved by themselves", pages, pages);
const wasRead = await run("return (await (await fetch('/admin/')).text()).length > 0");
check("the admin still answers", wasRead);

// Reading and answering without a connection
await go("/admin/reader/");
await nap(1500);
const post = await run("return document.querySelector('[data-do=like]:not([aria-pressed=true])')?.closest('[data-id]').dataset.id");
check("there is a post to try this on", post, "follow a site first");
const heading = await run("return document.querySelector('h1').innerText");
await setDown(true);
await go("/admin/reader/");
check("the edition opens", (await run("return document.querySelector('h1').innerText")) === heading, await run(main));
check("and says it was saved", (await run(main)).includes("You're offline. This page was saved"), (await run(main)).slice(0, 300));
await shot("offline-edition");
const item = `document.querySelector('[data-id="${post}"]')`;
await run(`${item}.querySelector('[data-do=like]').click()`);
await nap(700);
check("a like waits", (await run(waiting)) === 1 && (await run(main)).includes("1 thing goes out"), await run(main));
await run(`${item}.querySelector('[data-do=like]').click()`);
await nap(700);
check("taking it back cancels it", (await run(waiting)) === 0 && (await run(`return ${item}.querySelector('[data-do=like]').getAttribute('aria-pressed')`)) === "false");
await run(`${item}.querySelector('[data-do=like]').click()`);
await nap(500);
const answered = await run("return [...document.querySelectorAll('.rd-item')].find((one) => one.querySelector('[data-do=reply]'))?.dataset.id");
const reply = `Written on a train ${Date.now()}`;
await run(`const one = document.querySelector('[data-id="${answered}"]'); one.querySelector('[data-do=reply]').click(); const box = one.querySelector('textarea'); box.value = ${JSON.stringify(reply)}; box.dispatchEvent(new Event('input')); one.querySelector('form.rd-reply').requestSubmit()`);
await nap(800);
check("so does a reply", (await run(waiting)) === 2 && (await run(`return document.querySelector('[data-id="${answered}"] [data-reply]').innerText`)).toLowerCase().includes("waiting to go out"));
await go("/admin/reader/");
check("both still show after opening it again", (await until(`return ${item}.querySelector('[data-do=like]').getAttribute('aria-pressed') === "true"`)) === true && (await run(main)).includes(reply));
await shot("offline-waiting");

// Pages that aren't saved
await go("/admin/numbers/");
const instead = await run(main);
check("another page says what there is", instead.includes("You're offline") && instead.includes("isn't saved on this device") && instead.includes(reply) && instead.includes("Like"), instead);
await shot("offline-device");

// Writing
await go("/admin/posts/new/");
await run("document.querySelector('[data-kind-value=article]').click(); const set = (name, value) => { const f = document.getElementById('writer').elements[name]; f.value = value; f.dispatchEvent(new Event('input', { bubbles: true })) }; set('title', 'From the train'); set('content', 'Nothing but hills.')");
check("a draft is saved here", await until("return document.querySelector('[data-saved]').textContent === 'Saved on this device'"), await run("return document.querySelector('[data-saved]').textContent"));
await run("const box = document.querySelector('[data-tag-input] input:not([type=hidden])'); box.value = 'trains'; box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))");
await nap(2500);
await shot("offline-writing");
const address = await run("return location.pathname + location.search");
await go(address);
check("and is still there after closing it", (await until("return document.getElementById('writer').elements.content.value === 'Nothing but hills.' && document.getElementById('writer').elements.title.value === 'From the train' && document.querySelector('[data-tag-chips]').innerText.includes('trains')")) === true, await run("return document.querySelector('[data-tag-chips]').innerText"));
await run("[...document.querySelectorAll('button')].find((b) => b.value === 'publish').click()");
await nap(900);
check("publishing says it can't", (await run("return document.body.innerText")).includes("It isn't published"), await run("return document.body.innerText"));
await go("/admin/offline/");
check("three things wait", (await run(waiting)) === 3 && (await run(main)).includes("From the train"), await run(main));

// And back
seen.length = 0;
await setDown(false);
check("all of it goes out", (await until(`return (await ichorOutbox.all()).length === 0`, 20000)) === true, await run("return JSON.stringify(await ichorOutbox.all())"));
await nap(1500);
check("each of them once", seen.filter((path) => path.endsWith("/like/")).length === 1 && seen.filter((path) => path.endsWith("/reply/")).length === 1 && seen.filter((path) => path === "/admin/posts/new/").length === 1, seen);
await go("/admin/posts/");
check("the draft is on the site, as a draft", (await run(main)).includes("From the train"), (await run(main)).slice(0, 500));
await go("/admin/reader/");
check("the like and the reply too", (await run(`return ${item}.querySelector('[data-do=like]').getAttribute('aria-pressed')`)) === "true" && (await run(main)).includes(reply) && !(await run(main)).includes("saved"), (await run(main)).slice(0, 300));

// A reply that arrived while the answer got lost
const twice = await run(`const out = []; for (let i = 0; i < 2; i++) { const f = new FormData(); f.set('content', ${JSON.stringify(reply)}); out.push((await (await fetch('/admin/reader/posts/${answered}/reply/', { method: 'POST', body: f, headers: { Accept: 'application/json' } })).json()).undo.fields.slug) } return out`);
check("the same reply twice is one", twice[0] === twice[1], twice);

// Something shared from another app
await run(`const form = document.createElement('form'); form.method = 'post'; form.enctype = 'multipart/form-data'; form.action = '/admin/write/share/'; for (const [name, value] of [['title', 'A page'], ['text', 'look https://a.example/x']]) { const i = document.createElement('input'); i.name = name; i.value = value; form.append(i) } document.body.append(form); form.submit()`);
await nap(2500);
check("a link becomes a bookmark", (await run("return document.getElementById('writer').elements.bookmark_of.value")) === "https://a.example/x", await run("return location.href"));
await go("/admin/");
await run(`const canvas = document.createElement('canvas'); canvas.width = canvas.height = 20; const blob = await new Promise((r) => canvas.toBlob(r)); const files = new DataTransfer(); files.items.add(new File([blob], 'a b.png', { type: 'image/png' })); const form = document.createElement('form'); form.method = 'post'; form.enctype = 'multipart/form-data'; form.action = '/admin/write/share/'; const i = document.createElement('input'); i.type = 'file'; i.name = 'photos'; i.files = files.files; form.append(i); document.body.append(form); form.submit()`);
check("a photo becomes a photo post", await until("return document.querySelectorAll('[data-photo-cards] img').length === 1", 15000), await run("return location.href"));

// Signing out
await go("/admin/");
await run("document.querySelector('form[action$=\"/admin/logout/\"]').requestSubmit()");
await nap(2500);
await go("/admin/login/");
check("logging out clears the device", (await run("return (await caches.keys()).filter((name) => ['ichor-pages', 'ichor-pictures'].includes(name)).length")) === 0, await run("return (await caches.keys()).join()"));
check("no script broke", !problems.filter((text) => !/Failed to fetch|NetworkError|AbortError/.test(text)).length, problems);
console.log(`${passed} checks passed`);
stop(0);
