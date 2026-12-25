// Check the editor (editor/) as someone uses it, in a real Chrome: typing, pictures, tables, links, pasting, and what
// ends up in the text that is saved.
//
//     node dev/check_editor.mjs [http://localhost:8787]        (while `npm run dev` runs)
//
// SHOTS=folder keeps pictures of what it saw.
import { chrome, nap } from "./chrome.mjs";

const BASE = process.argv[2] || "http://localhost:8787";
const page = await chrome();
const { run, until, press, type, click, place, shot } = page;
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
const DOC = "document.getElementById('writer').elements.content.value";
const doc = () => run(`return ${DOC}`);
const is = async (what, wanted) => {
	const seen = await doc();
	await check(what, wanted instanceof RegExp ? wanted.test(seen) : seen === wanted, JSON.stringify(seen));
};
/** Starts over with this text and the cursor at its end, or where the | is. */
const start = async (text) => {
	const at = text.indexOf("|");
	const cursor = /[^|]\|[^|]/.test(` ${text} `) && !text.includes("| ") ? at : -1;
	const plain = cursor < 0 ? text : text.slice(0, cursor) + text.slice(cursor + 1);
	await run(`const box = document.getElementById('writer').elements.content; box.value = ${JSON.stringify(plain)}; box.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.cm-content').focus()`);
	await press("Ctrl+End");
	if (cursor >= 0) await press("ArrowLeft", plain.length - cursor);
};
const PICTURE = "const picture = async (name, width, height, color) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const pen = canvas.getContext('2d'); pen.fillStyle = color; pen.fillRect(0, 0, width, height); return new File([await new Promise((done) => canvas.toBlob(done))], name, { type: 'image/png' }) };";
/** Pastes what this code puts in `data`. */
const paste = (code) => run(`${PICTURE} const data = new DataTransfer(); ${code}; document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))`);
const html = (text, plain = "x") => paste(`data.setData('text/html', ${JSON.stringify(text)}); data.setData('text/plain', ${JSON.stringify(plain)})`);
const arrived = (n) => until(`return !document.querySelector('[data-waiting]') && document.querySelectorAll('.cm-picture').length === ${n}`);
const focused = () => run("const one = document.activeElement; return one.closest('.cm-alt') ? 'alt' : one.closest('.cm-table') ? 'cell' : one.className.includes('cm-content') ? 'text' : one.tagName");
const MEDIA = "/media/[\\w./-]+\\.png";
const matches = (template) => new RegExp(`^${template.replace(/[[\]()!*+?.\\|]/g, "\\$&").replaceAll("MEDIA", MEDIA)}$`);

await page.go(`${BASE}/admin/login/`);
await run("document.getElementById('key').value = 'local-owner-key'; document.querySelector('form').submit()");
await nap(1200);
await page.go(`${BASE}/admin/posts/new/?kind=article`);

// --- Typing
await type("Written in Chrome\n");
await check("Enter in the title goes to the text", (await focused()) === "text");
await type("Some **bold** and `code`.\n\n## Why\n\n- one\ntwo\n\nAfter");
await is("lists go on, and end with an empty line", "Some **bold** and `code`.\n\n## Why\n\n- one\n- two\n\nAfter");
const seen = () => run("return document.querySelector('.cm-content').innerText");
await check("the marks step aside", !/\*\*|##|`/.test(await seen()), await seen());
await check("bold is bold", (await run("return getComputedStyle(document.querySelector('.cm-strong')).fontWeight")) === "700");
await shot("editor-text");
await press("Ctrl+Home");
await press("ArrowRight", 7);
await check("and come back where the cursor is", (await seen()).includes("**bold**") && !(await seen()).includes("##"));
await start("- a\n- |");
await type("- b");
await is("a bullet typed twice is one", "- a\n- b");
await start("- a\n- b|");
await press("Tab");
await is("Tab goes in", "- a\n  - b");
await press("Shift+Tab");
await is("and out", "- a\n- b");
await start("> said|");
await type("\nmore\n\nMe");
await is("quotes end the same way", "> said\n> more\n\nMe");
await start("one");
await press("Shift+Enter");
await type("two");
await is("a line break that the site knows", "one\\\ntwo");

// --- Marks
await start("some pe|as here");
await press("Ctrl+b");
await is("a word becomes bold", "some **peas** here");
await press("Ctrl+b");
await is("and plain again", "some peas here");
await start("");
await press("Ctrl+i");
await type("so");
await is("italic before there are words", "*so*");
await start("one two");
await press("Ctrl+Shift+ArrowLeft");
await press("Ctrl+b");
await press("Ctrl+i");
await is("bold and italic", "one ***two***");
await press("Ctrl+b");
await is("one of them off", "one *two*");
await start("- first\n- second");
await press("Ctrl+a");
await press("Ctrl+b");
await is("marks stay within their lines", "- **first**\n- **second**");
await start("a word");
await press("Ctrl+Shift+ArrowLeft");
await type("[");
await is("a bracket goes around what is selected", "a [word]");
await start("Title");
await press("Ctrl+Alt+2");
await is("a heading", "## Title");
await click("[data-md=heading]");
await is("smaller", "### Title");
await click("[data-md=heading]");
await is("and text", "Title");
await start("a\nb");
await press("Ctrl+a");
await click("[data-md=numbers]");
await is("numbers", "1. a\n2. b");
await click("[data-md=list]");
await is("bullets instead", "- a\n- b");
await press("Ctrl+a");
await click("[data-md=code]");
await is("lines of code", "```\n- a\n- b\n```");
await click("[data-md=code]");
await is("and not", "- a\n- b");

// --- At the selection
await start("choose me");
await press("Ctrl+Shift+ArrowLeft");
await check("there are buttons at a selection", await until("return document.querySelector('.cm-bubble')"));
await shot("editor-bubble");
await click(".cm-bubble .cm-do-bold");
await is("which work", "choose **me**");
await check("and know what is on", (await run("return document.querySelector('.cm-do-bold').getAttribute('aria-pressed')")) === "true");

// --- Pictures
await start("Before\n\n|\n\nAfter");
await paste("data.items.add(await picture('one.png', 900, 500, '#c45d28')); data.items.add(await picture('two.png', 400, 300, '#27509b'))");
await check("a picture asks what is on it", await until("return document.activeElement.closest('.cm-alt')"));
await type("A [red] one");
await check("both arrive", await arrived(2));
await check("without a word lost", (await focused()) === "alt" && (await run("return document.activeElement.value")) === "A [red] one", await run("return document.activeElement.value"));
await check("the bar counts what isn't described", (await until("return document.querySelector('[data-undescribed]:not([hidden])')?.innerText")) === "1 to describe");
await press("Enter");
await type("Blue");
await is("described where they are", matches("Before\n\n![A \\[red\\] one](MEDIA)\n\n![Blue](MEDIA)\n\nAfter"));
await shot("editor-pictures");
await press("Ctrl+z");
await is("there is one undo for everything", matches("Before\n\n![A \\[red\\] one](MEDIA)\n\n![](MEDIA)\n\nAfter"));
await press("Ctrl+Shift+z");
await press("Enter");
await type("Between");
await is("Enter goes on below", matches("Before\n\n![A \\[red\\] one](MEDIA)\n\n![Blue](MEDIA)\n\nBetween\n\nAfter"));
await press("ArrowUp", 2);
const chosen = () => run("return [...document.querySelectorAll('.cm-picked textarea')].map((box) => box.value).join()");
await check("the arrows stop at a picture", (await chosen()) === "Blue", await chosen());
await type("New");
await is("typing there doesn't replace it", matches("Before\n\n![A \\[red\\] one](MEDIA)\n\n![Blue](MEDIA)\n\nNew\n\nBetween\n\nAfter"));
await click(".cm-picture:first-of-type img");
await check("a click picks it", (await chosen()) === "A [red] one", await chosen());
await press("Backspace");
await is("Backspace takes it out", matches("Before\n\n![Blue](MEDIA)\n\nNew\n\nBetween\n\nAfter"));
await check("the page is still the page", (await run("return location.pathname")).startsWith("/admin/posts/"));

await start("Top\n\n![Moved](/media/x.png)\n\nMiddle\n\nBottom");
const from = await place(".cm-frame img, .cm-lost");
await run(`const data = new DataTransfer(); const image = document.querySelector('.cm-frame img'); const fire = (name, target, y) => target.dispatchEvent(new DragEvent(name, { dataTransfer: data, bubbles: true, cancelable: true, clientX: ${from.x}, clientY: y })); fire('dragstart', image, 0); const lines = [...document.querySelectorAll('.cm-line')]; const { bottom } = lines.at(-1).getBoundingClientRect(); fire('dragover', lines.at(-1), bottom - 2); fire('drop', lines.at(-1), bottom - 2)`);
await is("it can be dragged elsewhere", "Top\n\nMiddle\n\nBottom\n\n![Moved](/media/x.png)");
await run(`${PICTURE} const data = new DataTransfer(); data.items.add(await picture('three.png', 60, 40, '#14713b')); const line = document.querySelector('.cm-line'); const { top } = line.getBoundingClientRect(); for (const name of ['dragover', 'drop']) line.dispatchEvent(new DragEvent(name, { dataTransfer: data, bubbles: true, cancelable: true, clientX: 300, clientY: top + 1 }))`);
await check("a file is dropped where the line shows", await arrived(2));
await is("between two paragraphs", matches("![](MEDIA)\n\nTop\n\nMiddle\n\nBottom\n\n![Moved](/media/x.png)"));

// As fast as it goes: what is typed the moment a picture arrives is a change of its own.
await start("Fast");
await paste("data.items.add(await picture('fast.png', 60, 40, '#14713b'))");
await run("while (document.querySelector('[data-waiting]') || !document.querySelector('.cm-picture')) await new Promise((done) => setTimeout(done)); const box = document.querySelector('.cm-picture textarea'); box.value = 'Words'; box.dispatchEvent(new Event('input', { bubbles: true }))");
await is("words for a picture that just arrived", matches("Fast\n\n![Words](MEDIA)"));
await run("document.querySelector('.cm-content').focus()");
await press("Ctrl+z");
await is("undoing them leaves the picture", matches("Fast\n\n![](MEDIA)"));
// One that arrives before anything was drawn
await start("");
await run("window.laterFrame = window.requestAnimationFrame; window.requestAnimationFrame = (act) => laterFrame(() => setTimeout(act, 700))");
await paste("data.items.add(await picture('faster.png', 60, 40, '#14713b'))");
await check("arrives at once", await arrived(1));
await check("and is asked about all the same", await until("return document.activeElement.closest('.cm-alt')"));
await run("window.requestAnimationFrame = window.laterFrame");

await start("End");
await run("window.realUrl = JSON.parse(document.getElementById('writer-data').textContent).uploadUrl; const { open } = XMLHttpRequest.prototype; XMLHttpRequest.prototype.open = function (method, url) { open.call(this, method, window.isBroken ? '/admin/nothing/' : url) }; window.isBroken = true");
await paste("data.items.add(await picture('lost.png', 60, 40, '#000'))");
await check("one that doesn't arrive says so", await until("return document.querySelector('.cm-failed')?.innerText.includes('lost.png')"));
await type("Kept");
await run("document.querySelector('[value=publish]').click()");
await check("and nothing goes out without it", await until("return document.querySelector('.wb-toast')?.innerText.includes(\"didn't arrive\")"));
await run("window.isBroken = false");
await click("document.querySelector('.cm-state button')");
await check("trying again works", await arrived(1));
await is("with what was said about it", matches("End\n\n![Kept](MEDIA)"));

// --- Tables
await start("");
await type("/tab");
await check("a menu for what can be added", await until("return document.querySelector('.cm-menu li')?.innerText.includes('Table')"), await run("return document.querySelector('.cm-menu')?.innerText"));
await press("Enter");
await check("a table to fill in", (await focused()) === "cell");
await type("Part");
await press("Tab");
await type("For");
await press("Tab");
await type("a|b");
await press("Tab");
await type("*x*");
await is("each cell in its place", "| Part | For |\n| --- | --- |\n| a\\|b | *x* |");
await shot("editor-table");
await press("Tab");
await check("Tab at the end makes a row", (await doc()).endsWith("\n|  |  |"), await doc());
await press("Enter");
await type("Done");
await is("Enter on an empty one leaves", "| Part | For |\n| --- | --- |\n| a\\|b | *x* |\n\nDone");
await check("a cell reads as it will", (await run("return document.querySelector('.cm-table em').innerText")) === "x");
await press("ArrowUp", 2);
await check("the arrows go in", (await focused()) === "cell" && (await run("return document.activeElement.value")) === "a\\|b", await focused());
await click("[...document.querySelectorAll('.cm-table .cm-acts button')].find((one) => one.textContent === '+ Column')");
await type("New");
await is("columns", "| Part |  | For |\n| --- | --- | --- |\n| a\\|b | New | *x* |\n\nDone");

// --- Links
await start("see this");
await press("Ctrl+Shift+ArrowLeft");
await press("Ctrl+k");
await check("Ctrl+K asks where to", await until("return document.activeElement.closest('.cm-link-ask')"));
await check("and doesn't open the palette", !(await run("return document.getElementById('admin-palette').open")));
await type("example.com/a b");
await press("Enter");
await check("what isn't an address isn't taken", (await doc()) === "see this");
await press("Backspace", 2);
await press("Enter");
await is("an address without https", "see [this](https://example.com/a)");
await press("ArrowLeft");
await check("a card says where it goes", (await until("return document.querySelector('.cm-link-card a')?.innerText")) === "example.com/a");
await click("[...document.querySelectorAll('.cm-link-card button')].at(-1)");
await is("and takes it off", "see this");
await start("");
await press("Ctrl+k");
await nap(100);
await type("colo");
await check("pages of this site can be found", await until("return document.querySelector('.cm-link-ask li')?.innerText.includes('Colophon')"));
await shot("editor-link");
await press("Enter");
await is("by the address people see", "[Colophon](/page/colophon/)");

// --- Pasting
await start("read this");
await press("Ctrl+Shift+ArrowLeft");
await paste("data.setData('text/plain', 'https://a.example/x_(y)')");
await is("an address on words is a link", "read [this](https://a.example/x_%28y%29)");
await start("");
await paste("data.setData('text/plain', 'https://a.example/')");
await is("alone it is one too", "<https://a.example/>");
await press("Ctrl+z");
await is("unless that is undone", "https://a.example/");
await start("Mine.");
await html("<h1>Big</h1><p>Some <b>bold</b>, <i>soft </i>and <a href='https://a.example/'>linked</a> 2*3.</p><ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><pre><code class='language-js'>let a = `1`;</code></pre><table><tr><th>x</th><th>y|z</th></tr><tr><td>1</td><td>2</td></tr></table>");
await is("formatted text", "Mine.\n\n## Big\n\nSome **bold**, *soft* and [linked](https://a.example/) 2\\*3.\n\n- a\n  - b\n- c\n\n```js\nlet a = `1`;\n```\n\n| x | y\\|z |\n| --- | --- |\n| 1 | 2 |");
await start("A ");
await html("<meta charset='utf-8'><b style='font-weight:normal' id='docs-internal-guid-1'><span style='font-weight:700'>Google</span><span style='font-style:italic'> Doc</span></b>");
await is("Google's way of saying bold", "A **Google** *Doc*");
await start("");
await html("<div style='color:red'>plain</div><script>alert(1)</script>", "plain");
await nap(50);
await check("nothing worth keeping comes as text", !(await doc()).includes("alert"), await doc());
await start("```\ncode|\n```");
await html("<b>x</b>", "x");
await check("code stays code", !(await doc()).includes("**"), await doc());

// --- Finding, and the source
await start("one two one");
await press("Ctrl+f");
await check("finding in the text", await until("return document.activeElement.name === 'search'"));
await type("one");
await check("all of them", await until("return document.querySelectorAll('.cm-searchMatch').length === 2"));
await press("Escape");
await start("**x**\n\n![A](/media/x.png)");
await click("[data-source]");
await check("the Markdown as it is", (await seen()).includes("![A](/media/x.png)") && !(await run("return document.querySelector('.cm-picture')")));
await click("[data-source]");
await check("and back", await run("return Boolean(document.querySelector('.cm-picture'))"));
await is("nothing changed", "**x**\n\n![A](/media/x.png)");

// --- The bar stays
await start(`${"A paragraph of some length.\n\n".repeat(60)}End`);
await nap(200);
const [bar, top] = await run("return [document.querySelector('[data-tools]').getBoundingClientRect().top, document.querySelector('.wb-wbar').getBoundingClientRect().bottom]");
await check("the bar is there wherever someone is in the text", Math.abs(bar - top) < 2 && (await run("return scrollY")) > 500, [bar, top]);

// --- What is saved
await start("**Saved** with\n\n![Words](/media/x.png)");
await check("it saves itself", await until("return document.querySelector('[data-saved]').textContent === 'Saved just now'"), await run("return document.querySelector('[data-saved]').textContent"));
await page.go(`${BASE}${await run("return location.pathname")}`);
await is("and is there afterwards", "**Saved** with\n\n![Words](/media/x.png)");
await run("document.querySelector('[value=publish]').click()");
await check("and goes out", await until("return [...document.querySelectorAll('.wb-wbar a')].some((one) => one.innerText === 'View')"));

// --- A page, and a photo post
await page.go(`${BASE}/admin/pages/colophon/`);
const colophon = await doc();
await click(".cm-heading");
await press("ArrowDown", 12);
await check("looking changes nothing", (await doc()) === colophon);
await check("and asks for no saving", (await run("return document.querySelector('[data-saved]').textContent")) === "");
await page.go(`${BASE}/admin/posts/new/?kind=photo`);
await run("document.querySelector('.cm-content').focus()");
await paste("data.items.add(await picture('photo.png', 60, 40, '#000'))");
await check("a photo post keeps its photos apart", await until("return document.querySelectorAll('[data-photo-cards] img').length === 1"));
await is("and out of the text", "");

// --- A phone
await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
await page.go(`${BASE}/admin/posts/new/?kind=article`);
await start("## Heading\n\nText on a **phone**.\n\n- a list\n\n![A picture](/media/x.png)\n\nEnd");
await nap(200);
await check("the bar is at the bottom while typing", (await run("return Math.round(document.querySelector('[data-tools]').getBoundingClientRect().bottom)")) === 844, await run("return document.querySelector('[data-tools]').getBoundingClientRect().bottom"));
await check("and nothing is wider than the phone", (await run("return document.documentElement.scrollWidth")) <= 390, await run("return document.documentElement.scrollWidth"));
await shot("editor-phone");

await check("no script broke", !page.problems.length, page.problems);
console.log(`${passed} checks passed`);
await page.stop();
