// Check the parts of the admin that run in the browser (packages/browser), in a real Chrome.
//
//     node dev/check_islands.mjs [http://localhost:8787]        (in the folder of a running site)
//
// SHOTS=folder keeps pictures.
import { globSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { chrome, nap } from "./chrome.mjs";

const BASE = process.argv[2] || "http://localhost:8787";
const db = globSync(".cloudflare/state/**/*.sqlite")
	.filter((file) => !file.includes("metadata"))
	.map((file) => new DatabaseSync(file, { timeout: 20000 }))
	.find((one) => one.prepare("SELECT 1 FROM sqlite_master WHERE name = 'webmentions'").get());
const page = await chrome({ height: 1100 });
const { run, until, press, click, shot } = page;
let passed = 0;
const check = async (what, ok, seen) => {
	if (!ok) {
		console.log(`FAILED: ${what}`, seen ?? "", page.problems);
		await shot("failed");
		await page.stop();
		process.exit(1);
	}
	passed += 1;
};
/** Opens a screen, and waits until its islands run. */
const to = async (path) => {
	await page.go(`${BASE}/admin/${path}`);
	await check(`the islands of ${path || "today"} run`, await until("const all = [...document.querySelectorAll('[data-bw-island]')]; return all.length > 0 && all.every((one) => one.dataset.bwHydrated === '1')"), await run("return [...document.querySelectorAll('[data-bw-island]')].map((one) => one.outerHTML.slice(0, 200))"));
	await nap(100);
};
const said = (words) => until(`return document.querySelector('.wb-toasts').innerText.includes(${JSON.stringify(words)})`);
const button = (words, within = "body") => run(`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((one) => one.checkVisibility() && one.innerText.trim() === ${JSON.stringify(words)}).click()`);

await page.go(`${BASE}/admin/login/`);
await run("document.getElementById('key').value = 'local-owner-key'; document.querySelector('form').submit()");
await nap(1200);

// --- The inbox
db.exec("DELETE FROM comments; DELETE FROM webmentions; DELETE FROM social_responses");
const comment = db.prepare("INSERT INTO comments (id, post_id, author_name, content, created_at, status) VALUES (?, 1, ?, ?, ?, 'pending')");
["Ada", "Bo", "Cy", "Di"].forEach((name, i) => comment.run(i + 1, name, `Words of ${name}`, `2026-12-2${9 - i}T00:00:00.000+00:00`));
const statusOf = (id) => db.prepare("SELECT status FROM comments WHERE id = ?").get(id).status;
const shown = () => run("return [...document.querySelectorAll('.wb-details h2')].filter((one) => one.checkVisibility()).map((one) => one.innerText).join()");
const listed = () => run("return [...document.querySelectorAll('.wb-msg')].filter((one) => one.checkVisibility()).map((one) => one.querySelector('b').innerText).join()");
const waiting = () => run("return [...document.querySelectorAll('[data-waiting]')].map((one) => one.innerText || one.textContent).join()");
await to("inbox/");
await shot("inbox");
await check("the first message shows", (await shown()) === "Ada" && (await listed()) === "Ada,Bo,Cy,Di", [await shown(), await listed()]);
await click("[aria-controls=comment-3]");
await check("a click shows another", (await shown()) === "Cy", await shown());
await press("j");
await check("J goes on", (await shown()) === "Di", await shown());
await press("j");
await check("and stops at the end", (await shown()) === "Di", await shown());
await press("k", 3);
await check("K goes back", (await shown()) === "Ada", await shown());
await press("a");
await check("A approves", (await said("On your site now.")) && statusOf(1) === "approved", statusOf(1));
await check("and the next one shows", (await shown()) === "Bo" && (await listed()) === "Bo,Cy,Di", [await shown(), await listed()]);
await check("the counts follow", (await waiting()) === "3,3,3", await waiting());
await button("Undo", ".wb-toasts");
await check("that can be undone", await until("return [...document.querySelectorAll('.wb-details h2')].find((one) => one.checkVisibility())?.innerText === 'Ada'"), await shown());
await check("everywhere", statusOf(1) === "pending" && (await waiting()) === "4,4,4", [statusOf(1), await waiting()]);
await run("[...document.querySelectorAll('.wb-details textarea')].find((one) => one.checkVisibility()).focus()");
await page.type("Thanks jaks");
await check("what is typed isn't a shortcut", (await shown()) === "Ada" && statusOf(1) === "pending", await shown());
await button("Approve");
await check("a reply goes along", (await said("Your reply is too.")) && db.prepare("SELECT 1 FROM comments WHERE content = 'Thanks jaks'").get());
await press("j");
await press("s");
await check("S is for spam", (await said("Marked as spam.")) && statusOf(3) === "spam" && (await shown()) === "Di", [statusOf(3), await shown()]);
await button("Not this one");
await check("the last one gives its place to the one before", await until("return [...document.querySelectorAll('.wb-details h2')].find((one) => one.checkVisibility())?.innerText === 'Bo'"), await shown());
await button("Not this one");
await check("then it is empty", await until("return document.querySelector('.wb-nothing').checkVisibility() && document.querySelector('.wb-nothing').innerText.includes('All caught up.')"));
comment.run(9, "Ed", "Late", "2026-12-20T00:00:00.000+00:00");
comment.run(10, "Fi", "Later", "2026-12-21T00:00:00.000+00:00");
await to("inbox/?open=comment-9");
await check("a link opens its message", (await shown()) === "Ed", await shown());
db.exec("DELETE FROM comments WHERE id = 9");
await button("Approve");
await check("what is gone says so", await said("That didn't go through."), await run("return document.querySelector('.wb-toasts').innerText"));
await check("and stays", (await shown()) === "Ed", await shown());
page.problems.length = 0;
await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });
await to("inbox/?open=comment-10");
await shot("inbox-phone");
await check("on a phone a link goes to the message", await until("const top = document.querySelector('.wb-details').getBoundingClientRect().top; return Math.abs(top) < 2 || scrollY >= document.documentElement.scrollHeight - innerHeight - 2"), await run("return [document.querySelector('.wb-details').getBoundingClientRect().top, innerHeight, document.body.scrollHeight]"));
await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1100, deviceScaleFactor: 1, mobile: false });

// --- The palette
const isOpen = () => run("return document.getElementById('admin-palette').open");
const rows = () => run("return [...document.querySelectorAll('#admin-palette [role=option] a')].map((one) => one.firstChild.textContent)");
const focused = () => run("return document.activeElement.type === 'search' ? 'the field' : document.activeElement.innerText");
await to("");
await press("Ctrl+k");
await check("Ctrl K opens the palette", (await isOpen()) && (await focused()) === "the field" && (await rows()).length > 25, [await isOpen(), await focused(), await rows()]);
await page.type("conn");
await check("it finds places", (await rows()).join().includes("Connections") && (await rows()).length < 12, await rows());
await shot("palette");
// The first one empties the field, as Chrome does with every search.
await press("Escape", 2);
await check("Escape closes it", !(await isOpen()));
await click("[command=show-modal]");
await check("a button opens it, and it starts afresh", (await isOpen()) && (await focused()) === "the field" && (await rows()).length > 25, [await isOpen(), await focused(), await rows()]);
await page.type("colo");
await check("it finds pages", await until("return [...document.querySelectorAll('#admin-palette [role=option]')].some((one) => one.innerText.includes('Colophon'))"), await rows());
await press("Ctrl+k");
await check("Ctrl K also closes it", !(await isOpen()));
await press("Ctrl+k");
await page.type("zzzz");
await check("or says that there is nothing", await until("return document.querySelector('#admin-palette ul').innerText.includes('Nothing by that name.')"));
await click({ x: 20, y: 600 });
await check("a click next to it closes it", !(await isOpen()));
await press("Ctrl+k");
await page.type("site");
const third = await run("return document.querySelectorAll('#admin-palette [role=option] a')[2].pathname");
await press("ArrowDown", 3);
await press("ArrowUp");
await press("Enter");
await check("the arrows choose, and Enter goes there", await until(`return location.pathname === ${JSON.stringify(third)}`), [third, await run("return location.pathname")]);
await to("");
await press("c");
await check("C writes", await until("return location.pathname === '/admin/posts/new/'"), await run("return location.pathname"));
await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }] });
await to("");
if (await run("return matchMedia('(pointer: coarse)').matches")) {
	await run("document.querySelector('[command=show-modal]').click()");
	await check("with a finger it brings up no keyboard", (await isOpen()) && (await focused()) === "Close", await focused());
}
await page.send("Emulation.setEmulatedMedia", { features: [] });
await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });

await check("no script broke", page.problems.length === 0);
await page.stop();
console.log(`${passed} checks passed`);
