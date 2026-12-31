// Check the parts of the admin that run in the browser (packages/browser), in a real Chrome.
//
//     node dev/check_islands.mjs [http://localhost:8787]        (in the folder of a running site)
//
// SHOTS=folder keeps pictures.
import { globSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
/** Presses the button with these words, once it shows. */
const button = (words, within = "body") => until(`const one = [...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((one) => one.checkVisibility() && one.innerText.trim() === ${JSON.stringify(words)}); one?.click(); return Boolean(one)`);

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
await check("S is for spam", (await said("Marked as spam.")) && statusOf(3) === "spam" && (await shown()) === "Di", [statusOf(3), await shown(), await run("return document.querySelector('.wb-toasts').innerText + ' / ' + document.activeElement.outerHTML.slice(0, 200) + document.activeElement.value")]);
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

// --- The writer
db.exec("DELETE FROM posts WHERE title LIKE 'Written%'");
const note = () => run("return document.querySelector('[data-saved]').textContent");
const saved = () => until("return document.querySelector('[data-saved]').textContent === 'Saved just now'");
const row = (slug) => db.prepare("SELECT * FROM posts WHERE slug = ?").get(slug);
const shows = (selector) => run(`return document.querySelector(${JSON.stringify(selector)})?.checkVisibility() ?? false`);
const into = async (selector, text) => {
	await run(`const box = document.querySelector(${JSON.stringify(selector)}); box.focus(); box.select?.()`);
	await page.type(text);
};
await to("posts/new/");
await check("a note begins in its text", (await until("return document.activeElement.className.includes('cm-content')")) && !(await shows("#id_title")));
await click("[data-kind-value=article]");
await check("an article has a title", await shows("#id_title"));
await check("nothing is saved yet", (await note()) === "", await note());
await into("#id_title", "Written élan");
await check("the address follows the title", (await run("return document.getElementById('id_slug').value")).startsWith("written-"), await run("return document.getElementById('id_slug').value"));
await check("it saves itself", await saved(), await note());
await check("where the site says", (await run("return location.pathname + document.getElementById('id_slug').value")) === "/admin/posts/written-elan/written-elan" && row("written-elan"), await run("return location.pathname + document.getElementById('id_slug').value"));
await into("#id_title", "Written now");
await check("again and again", (await until("return location.pathname === '/admin/posts/written-now/'")) && row("written-now") && !row("written-elan"), await run("return location.pathname"));
db.exec("INSERT OR IGNORE INTO tags (tag) VALUES ('soup')");
await into("#id_tags_text", "sou");
await check("tags are suggested", await until("return document.querySelector('.tag-suggestions').innerText.includes('#soup')"), await run("return document.querySelector('.tag-input').innerHTML"));
await click(".tag-suggestion");
await into("#id_tags_text", "hot, spicy");
await press("Enter");
await check("Enter and a comma make tags, and don't send the form", (await run("return [...document.querySelectorAll('.tag-chip')].map((one) => one.innerText).join()")) === "#soup ×,#hot ×,#spicy ×", await run("return document.querySelector('.tag-chips').innerText"));
await press("Backspace");
await check("Backspace takes one away", (await run("return document.querySelectorAll('.tag-chip').length")) === 2);
await saved();
const tagsOf = (slug) => db.prepare("SELECT group_concat(tag) AS t FROM (SELECT t.tag FROM post_tags x JOIN tags t ON t.id = x.tag_id WHERE x.post_id = (SELECT id FROM posts WHERE slug = ?) ORDER BY 1)").get(slug).t;
await check("and they are saved", tagsOf("written-now") === "hot,soup", tagsOf("written-now"));
await shot("writer");
await into("#id_slug", "written-mine");
await into("#id_title", "Written later");
await check("an address of one's own stays", (await until("return location.pathname === '/admin/posts/written-mine/'")) && (await run("return document.getElementById('id_slug').value")) === "written-mine");
await saved();
await run("window.gone = null; window.open = () => (window.tab = { set location(to) { window.gone = to }, close: () => (window.gone = 'closed') })");
await button("Preview");
await check("the preview is of what is written", await until("return window.gone?.includes('/blog/post/written-mine/?preview=')"), await run("return window.gone"));
await into("#id_title", "Written last");
await button("Preview");
await check("also of the last word", (await until("return window.gone?.includes('preview=')")) && (await saved()) && row("written-mine").title === "Written last", row("written-mine").title);
await click("[data-kind-value=photo]");
// Chrome's own drag, with files from this machine
const pictures = ["a", "b"].map((name) => join(tmpdir(), `ichor-${process.pid}-${name}.png`));
const picture = await run("const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40; return canvas.toDataURL('image/png').split(',')[1]");
for (const file of pictures) writeFileSync(file, Buffer.from(picture, "base64"));
const zone = await run("const box = document.querySelector('.wb-drop').getBoundingClientRect(); return [box.left + 20, box.top + 20]");
const drag = (type) => page.send("Input.dispatchDragEvent", { type, x: zone[0], y: zone[1], data: { items: [], files: pictures, dragOperationsMask: 1 } });
await drag("dragEnter");
await drag("dragOver");
await check("the place for photos lights up", await until("return document.querySelector('.wb-drop').classList.contains('wb-over')"));
await drag("drop");
await check("photos can be dropped", await until("return document.querySelectorAll('.wb-photos li').length === 2"));
for (const file of pictures) rmSync(file);
await check("and the light goes out", !(await run("return document.querySelector('.wb-drop').classList.contains('wb-over')")));
await into(".wb-photos li input", "First");
await button("Later →");
await check("and put in another order", (await run("return [...document.querySelectorAll('.wb-photos li')].map((one) => one.querySelector('input').value).join('|')")) === "|First", await run("return document.querySelector('.wb-photos').innerHTML"));
await saved();
const photosOf = () => db.prepare("SELECT f.alt_text AS alt FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.owner_type = 'post' AND a.owner_id = (SELECT id FROM posts WHERE slug = 'written-mine') ORDER BY a.sort_order").all().map((one) => one.alt).join("|");
await check("which is saved", photosOf() === "|First", photosOf());
await shot("writer-photos");
await run("[...document.querySelectorAll('.wb-photos button')].find((one) => one.innerText === 'Remove').click()");
await check("one can go", (await saved()) && (await until("return document.querySelectorAll('.wb-photos li').length === 1")) && (await nap(1800), await saved()) && photosOf() === "First", photosOf());
await run("const more = document.querySelector('.wb-kinds select'); more.value = 'event'; more.dispatchEvent(new Event('change', { bubbles: true }))");
await check("other kinds ask other things", (await shows("#id_event_start")) && !(await shows("#id_like_of")) && (await run("return document.querySelector('[data-goes-to]').innerText.length > 3")), await run("return document.querySelector('[data-goes-to]').innerText"));
await shot("writer-event");
await run("document.querySelector('[value=publish]').click()");
await check("what is missing is said, and gets the focus", await until("return document.querySelector('.wb-problems').innerText.includes('Event start time is required.') && document.activeElement.id === 'id_event_start'"), await run("return [document.querySelector('.wb-problems').innerText, document.activeElement.outerHTML]"));
await nap(2500);
await check("and it isn't tried over and over", (await note()) === "Not saved yet", await note());
await click("[data-kind-value=note]");
await run("const box = document.getElementById('id_content'); box.value = 'Words'; box.dispatchEvent(new Event('input', { bubbles: true }))");
await saved();
await button("Schedule");
await run("const when = document.querySelector('#schedule input'); when.value = '2027-05-01T10:00'; when.dispatchEvent(new Event('input', { bubbles: true }))");
await button("Cancel");
await check("a time isn't kept without scheduling", await until("return !document.getElementById('schedule').open && document.querySelector('#schedule input').value === ''"));
await button("Schedule");
await run("const when = document.querySelector('#schedule input'); when.value = '2027-05-01T10:00'; when.dispatchEvent(new Event('input', { bubbles: true }))");
await button("Schedule it");
await check("scheduling", (await said("It goes out May 1, 10:00 AM.")) && row("written-mine").published_on?.startsWith("2027-05-01"), row("written-mine"));
await to("posts/written-mine/");
await run("document.querySelector('[value=publish]').click()");
await check("publishing", await until("return [...document.querySelectorAll('.wb-wbar a')].some((one) => one.innerText === 'View')"));
await to("posts/written-mine/");
await into("#id_title", "Written in public");
await nap(2500);
await check("what is public doesn't save itself", (await note()) === "Not saved yet" && row("written-mine").title !== "Written in public" && (await run("return Boolean(document.querySelector('leave-guard'))")), await note());
await press("Ctrl+s");
await check("Ctrl S does", (await said("Saved.")) && row("written-mine").title === "Written in public" && !(await run("return Boolean(document.querySelector('leave-guard'))")), row("written-mine").title);

// --- What the server drew is what the browser goes on with, and if something else changed it, all still works
db.exec("UPDATE posts SET source = 'bluesky', source_id = 'check-1', source_url = 'https://bsky.app/profile/a.test/post/1' WHERE slug = 'written-mine'");
await to("posts/written-mine/");
await check("a post that was collected", (await run("return document.querySelector('form').innerText.includes('Collected from Bluesky: see it there')")) && page.problems.length === 0, await run("return document.querySelector('form').innerText.slice(-300)"));
const meddling = await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "new MutationObserver((_, all) => { const bar = document.querySelector('.wb-wbar'); if (bar) (all.disconnect(), bar.prepend(document.createElement('i'))) }).observe(document, { childList: true, subtree: true })" });
await to("posts/written-mine/");
await check("an extension that adds something", page.problems.length === 1 && page.problems[0].includes("SSR mismatch") && (await shows(".cm-content")) && (await shows("[data-tools]")), page.problems);
page.problems.length = 0;
await page.send("Page.removeScriptToEvaluateOnNewDocument", meddling);

// --- A check-in, a track, and a page
await page.send("Browser.grantPermissions", { permissions: ["geolocation"] });
await page.send("Emulation.setGeolocationOverride", { latitude: 45.5, longitude: -122.6, accuracy: 5 });
await to("posts/new/?kind=checkin");
await button("Use my location");
await check("where the browser is", await until("return document.getElementById('id_checkin_latitude').value === '45.500000' && document.getElementById('id_checkin_longitude').value === '-122.600000'"), await run("return document.getElementById('id_checkin_latitude').value"));
await to("posts/new/?kind=activity");
await into("#id_title", "Written on a hike");
await into("#id_activity_type", "Hike");
await run(`const points = [...Array(10).keys()].map((n) => '<trkpt lat="45.5" lon="-122.' + (600 + n) + '"></trkpt>').join(''); const data = new DataTransfer(); data.items.add(new File(['<gpx version="1.1"><trk><trkseg>' + points + '</trkseg></trk></gpx>'], 'home.gpx')); const input = document.querySelector('#gpx-file'); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true }))`);
await nap(200);
await run("const box = document.querySelector('[name=gpx_trim_distance]'); box.value = '100'; box.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[value=publish]').click()");
await check("a track goes along", (await until("return document.querySelector('.wb-sheet').innerText.includes('take it off')")) && db.prepare("SELECT 1 FROM attachments a JOIN posts p ON p.id = a.owner_id WHERE a.owner_type = 'post' AND a.role = 'gpx' AND p.title = 'Written on a hike'").get(), await run("return document.querySelector('.wb-problems')?.innerText"));
await to("pages/new/");
await into("#id_title", "Written page");
await run("const box = document.getElementById('id_content'); box.value = 'Words'; box.dispatchEvent(new Event('input', { bubbles: true }))");
await button("Publish");
await check("a page", await until("return location.pathname === '/admin/pages/written-page/'"), await run("return document.querySelector('.wb-problems')?.innerText"));
await shot("writer-page");
db.exec("DELETE FROM pages WHERE slug = 'written-page'; DELETE FROM posts WHERE title LIKE 'Written%'");

await check("no script broke", page.problems.length === 0);
await page.stop();
console.log(`${passed} checks passed`);
