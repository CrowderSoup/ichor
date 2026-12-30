// Check what the admin does by hand, in a real Chrome: putting things in order, switches, the card beside a form, and asking first.
//
//     node dev/check_screens.mjs [http://localhost:8787]        (while `npm run dev` runs)
//
// SHOTS=folder keeps pictures of every kind of screen.
import { chrome, nap } from "./chrome.mjs";

const BASE = process.argv[2] || "http://localhost:8787";
const page = await chrome({ height: 1100 });
const { run, until, press, click, place, mouse, shot, asked } = page;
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
const to = (path) => page.go(`${BASE}/admin/${path}`);
const said = (words) => until(`return document.querySelector('.wb-toasts').innerText.includes(${JSON.stringify(words)})`);
const order = () => run("return [...document.querySelectorAll('[data-sort-id]')].map((row) => row.dataset.sortId).join()");

// The plugins say what to show every minute, and this can't wait for that.
for (let i = 0; i < 8; i++) await fetch(`${BASE}/cdn-cgi/local/scheduled`);
await to("login/");
await run("document.getElementById('key').value = 'local-owner-key'; document.querySelector('form').submit()");
await nap(1200);

// --- Every screen opens without a script that breaks
for (const path of ["", "inbox/", "reader/", "reader/following/", "posts/", "pages/", "files/", "trash/", "goals/", "goals/new/", "projects/", "projects/ichor/", "projects/from-repo/", "projects/families/", "numbers/", "connections/", "connections/projects/", "connections/apps/", "connections/webmentions/", "connections/strava/", "site/", "site/themes/", "site/redirects/", "site/sections/"]) {
	await to(path);
	await check(`${path || "today"} opens`, (await run("return document.querySelector('h1')?.innerText.length > 0 && !document.body.innerText.includes('Something went wrong')")) && page.problems.length === 0, await run("return document.body.innerText.slice(0, 300)"));
	await check(`${path || "today"} fits`, await run("return document.documentElement.scrollWidth <= innerWidth"));
	await shot(`screen-${path.replaceAll("/", "-") || "today"}`);
}

// --- In order
await to("projects/");
const before = await order();
const handles = "[data-sort-id] [data-handle]";
await run(`document.querySelectorAll('${handles}')[1].focus()`);
await press("ArrowUp");
await check("an arrow key moves a row", (await order()) !== before, before);
await nap(800);
const moved = await order();
await to("projects/");
await check("and it is kept", (await order()) === moved, [before, moved, await order()]);
const from = await place(`document.querySelectorAll('${handles}')[0]`);
const over = await place(`document.querySelectorAll('${handles}')[1]`);
await mouse("mousePressed", from.x, from.y);
await mouse("mouseMoved", over.x, over.y);
await mouse("mouseReleased", over.x, over.y);
await nap(800);
const dragged = await order();
await to("projects/");
await check("so does dragging", dragged !== moved && (await order()) === dragged, [moved, dragged, await order()]);

// --- A switch
const isOn = () => run("return document.querySelector('[data-switch]').checked");
const was = await isOn();
await click("[data-switch]");
await nap(800);
await to("projects/");
await check("a switch saves itself", (await isOn()) !== was);

// --- The card beside the form
await to("projects/ichor/");
await run("const f = document.querySelector('[name=name]'); f.focus(); f.select()");
await page.type("Zither");
await run("const f = document.querySelector('[name=description]'); f.focus(); f.select()");
await page.type("It *does* [things](https://a.example)");
const card = await run("return document.querySelector('[data-preview]').innerText");
await check("the card follows what is typed", /Zither/.test(card) && /It does things/.test(card), card);
await check("and there is something to save", await run("return !document.querySelector('[data-dirty-bar]')?.hidden"));
await shot("card");
await run("document.querySelector('form[data-dirty] [name=name]').form.requestSubmit()");
await check("it is saved", await until("return document.querySelector('h1')?.innerText.includes('Zither')"), await run("return document.body.innerText.slice(0, 500)"));

// --- Asking first
await run("await fetch('/admin/connections/apps/', { headers: { accept: 'text/html' } })");
await to("connections/apps/");
const tokens = () => run("return document.querySelectorAll('form[data-confirm]').length");
const had = await tokens();
await check("there is something to remove", had > 0);
asked.all.length = 0;
asked.yes = false;
await click("form[data-confirm] button");
await nap(500);
await check("it asks, and no is no", asked.all.length === 1 && (await tokens()) === had, asked.all);
asked.yes = true;
await click("form[data-confirm] button");
await nap(1000);
await to("connections/apps/");
await check("yes is yes", (await tokens()) < had, asked.all);

// --- Undoing, from the message that says what was done
await to("projects/ichor/");
const wasPublic = await run("return document.querySelector('.wb-pill')?.innerText");
await run("[...document.querySelectorAll('form')].find((f) => f.elements._act?.value === 'visibility').requestSubmit()");
await nap(1200);
await check("a message offers to undo", await until("return [...document.querySelectorAll('.wb-toasts button, .wb-toasts a')].some((b) => /undo/i.test(b.innerText))"), await run("return document.querySelector('.wb-toasts').innerText"));
await run("[...document.querySelectorAll('.wb-toasts button, .wb-toasts a')].find((b) => /undo/i.test(b.innerText)).click()");
await nap(1200);
await to("projects/ichor/");
await check("which it does", (await run("return document.querySelector('.wb-pill')?.innerText")) === wasPublic, wasPublic);

// --- An address to copy
await to("connections/projects/");
await click("[data-select]");
await check("a click selects it", (await run("return getSelection().toString() || document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)")).includes("/hooks/projects/"));

// --- On a phone everything is there too, and nothing sticks out
await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
for (const path of ["", "posts/", "projects/", "projects/ichor/", "projects/families/", "goals/", "connections/", "connections/projects/", "site/"]) {
	await to(path);
	await check(`${path || "today"} fits on a phone`, await run("return document.documentElement.scrollWidth <= innerWidth"), await run("return [...document.querySelectorAll('main *')].filter((x) => x.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map((x) => x.outerHTML.slice(0, 120)).join(' | ')"));
	await shot(`phone-${path.replaceAll("/", "-") || "today"}`);
}

await check("no script broke", page.problems.length === 0);
await page.stop();
console.log(`${passed} checks passed`);
