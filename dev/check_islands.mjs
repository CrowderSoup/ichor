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

// --- The reader
db.exec("DELETE FROM feeds; UPDATE reader SET days = 'daily', minute = 360, read_at = NULL; UPDATE site SET site_url = 'https://blog.example', clock_changes = '[[0, 0]]'; DELETE FROM posts WHERE kind IN ('like', 'reply', 'repost', 'bookmark')");
const out = new Date();
out.setUTCHours(6, 0, 0, 0);
if (out > new Date()) out.setUTCDate(out.getUTCDate() - 1);
const stamp = (hours) => new Date(out - hours * 3600e3).toISOString().replace("Z", "+00:00");
const feed = db.prepare("INSERT INTO feeds (id, address, site_url, feed_url, name, added_at, fetched_at, level) VALUES (?, ?, ?, ?, ?, ?, ?, 'edition')");
[["Ann", "ann.example"], ["Bo", "bo.example"], ["Cy", "cy.example"]].forEach(([name, host], i) => feed.run(i + 1, host, `https://${host}/`, `https://${host}/feed`, name, stamp(300), stamp(1)));
const entry = db.prepare("INSERT INTO entries (id, feed_id, uid, url, title, html, lead, words, shape, published_at, out_at) VALUES (?, ?, ?, ?, ?, ?, 'It starts', ?, ?, ?, ?)");
const words = "<p>Some more words to read. </p>".repeat(60);
entry.run(1, 1, "1", `${BASE}/healthz?1`, "Long one", words, 900, "long", stamp(5), stamp(5));
entry.run(2, 1, "2", `${BASE}/healthz?2`, "Long two", words, 900, "long", stamp(6), stamp(6));
entry.run(3, 2, "3", `${BASE}/healthz?3`, "", words, 400, "note", stamp(5), stamp(5));
for (const id of [4, 5, 6, 7]) entry.run(id, 2, `${id}`, `${BASE}/healthz?${id}`, "", `<p>Note number ${id}</p>`, 3, "note", stamp(5), stamp(5));
entry.run(8, 3, "8", `${BASE}/healthz?8`, "Liked something", "<p>x</p>", 1, "passing", stamp(5), stamp(5));
const own = (kind) => db.prepare("SELECT COUNT(*) AS n FROM posts WHERE kind = ? AND deleted = 0").get(kind).n;
const marked = () => run("return document.querySelector('[data-on]')?.id");
const tally = () => run("return document.querySelector('.rd-end').innerText");
const inPost = (id, code) => run(`const post = document.getElementById('post-${id}'); ${code}`);
await to("reader/");
await shot("reader");
await check("the edition is there", (await run("return document.querySelectorAll('.rd-item').length")) === 8, await run("return document.querySelector('main').innerText"));
await press("j");
const firstOne = await marked();
await press("j");
await check("J marks a post and goes on", firstOne && (await until(`return document.querySelector('[data-on]').id !== '${firstOne}'`)), [firstOne, await marked()]);
await press("k");
await check("K goes back", await until(`return document.querySelector('[data-on]').id === '${firstOne}'`), [firstOne, await marked()]);
await press("o");
await check("O opens it", await until(`return document.querySelector('#${firstOne} > details').open && document.querySelector('#${firstOne} .rd-open').innerText === 'Fold it up'`));
await press("o");
await check("and folds it up", await until(`return !document.querySelector('#${firstOne} > details').open && /^Read, \\d/.test(document.querySelector('#${firstOne} .rd-open').innerText)`), await run(`return document.querySelector('#${firstOne}').innerText`));
await click("#post-2 summary h3");
await check("so does a click, and the title gets the focus", await until("return document.querySelector('#post-2 > details').open && document.activeElement.matches('#post-2 h3')"), await run("return document.activeElement.outerHTML.slice(0, 200)"));
await shot("reader-open");
await press("l");
await check("L likes it", await until(`return document.querySelector('#${firstOne} [aria-label=Like]').getAttribute('aria-pressed') === 'true'`));
await check("and the end says so", (await until("return document.querySelector('.rd-end').innerText.includes('You liked 1 post.')")) && (await said("Undo")) && own("like") === 1, [await tally(), own("like")]);
await button("Undo", ".wb-toasts");
await check("which can be undone", (await until("return !document.querySelector('.rd-end').innerText.includes('You liked')")) && own("like") === 0, [await tally(), own("like")]);
await inPost(3, "post.querySelector('[aria-label=\"Reply to Bo\"]').click()");
await check("a reply gets the focus", await until("return document.activeElement.matches('#post-3 textarea')"));
await page.type("Good point, l");
await run("location.reload()");
await nap(600);
await to("reader/");
await inPost(3, "post.querySelector('[aria-label=\"Reply to Bo\"]').click()");
await check("what was typed is still there", await until("return document.querySelector('#post-3 textarea')?.value === 'Good point, l'"), await inPost(3, "return post.querySelector('textarea')?.value"));
await run("const range = document.createRange(); range.selectNodeContents(document.querySelector('#post-4 .rd-body p')); getSelection().removeAllRanges(); getSelection().addRange(range); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))");
await nap(100);
await button("Quote in a reply");
await check("words can be quoted", await until("return document.querySelector('#post-4 textarea')?.value === '> Note number 4\\n\\n'"), await inPost(4, "return post.querySelector('textarea')?.value"));
await shot("reader-reply");
await page.type("Yes");
await press("Ctrl+Enter");
await check("Ctrl Enter sends it", (await until("return document.querySelector('#post-4 .rd-sent')?.innerText.includes('Note number 4')")) && own("reply") === 1, await inPost(4, "return post.innerText"));
await check("and the end knows", (await tally()).includes("You wrote back to Bo."), await tally());
await button("Undo", ".wb-toasts");
await check("undoing brings the words back", await until("return document.querySelector('#post-4 textarea')?.value.endsWith('Yes')"), await inPost(4, "return post.innerText"));
await click("#post-4 [aria-label=More]");
await check("the menu opens", await until("return document.querySelector('.rd-menu:popover-open')?.innerText.includes('See less of Bo') && document.activeElement.innerText.includes('Keep for later')"), await run("return document.activeElement.innerText"));
await shot("reader-menu");
const near = await run("const menu = document.querySelector('.rd-menu:popover-open').getBoundingClientRect(); const dots = document.querySelector('#post-4 [aria-label=More]').getBoundingClientRect(); return [menu.left - dots.left, menu.top - dots.bottom, dots.top - menu.bottom]");
await check("next to its button", Math.abs(near[0]) < 260 && (Math.abs(near[1]) < 12 || Math.abs(near[2]) < 12), near);
await press("ArrowDown");
await check("the arrows go through it", (await run("return document.activeElement.innerText")).startsWith("Repost"));
await press("ArrowUp", 2);
await check("and around", (await run("return document.activeElement.innerText")).startsWith("Open on"));
await press("Escape");
await click("#post-4 [aria-label=More]");
await button("Keep for later\nOnly you see it", ".rd-menu");
await check("keeping shows at the end", await until("return document.querySelector('.rd-end').innerText.includes('Read what you kept (1)')"), await tally());
await check("the menu is gone", await run("return !document.querySelector('.rd-menu:popover-open')"));
await check("a long note is cut off", await inPost(3, "return post.querySelector('.rd-body').offsetHeight < 480"));
await click("#post-3 .rd-rest summary");
await check("until someone wants the rest", await inPost(3, "return post.querySelector('.rd-body').offsetHeight > 600 && !post.querySelector('.rd-rest summary').checkVisibility()"), await inPost(3, "return post.querySelector('.rd-body').offsetHeight"));
await click(".rd-more summary");
await check("and notes unfold", await inPost(7, "return post.checkVisibility()"));
await run("document.querySelector('#passing').scrollIntoView({ block: 'start' })");
await check("the list beside it says where you are", (await run("return document.querySelectorAll('.rd-rail a').length")) >= 3);

await check("no script broke", page.problems.length === 0);
await page.stop();
console.log(`${passed} checks passed`);
