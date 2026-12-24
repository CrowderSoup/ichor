// What a page of the docs has besides its text: a list of its parts, links to them, copying, and what comes next.
const side = document.querySelector("[data-side]");
const prose = document.querySelector("[data-prose]");
const wide = matchMedia("(min-width: 56.01rem)");
const fit = () => { side.open = wide.matches; };
fit();
wide.addEventListener("change", fit);

// The same names that GitHub gives headings, since links in the docs use those.
const taken = {};
const parts = [...prose.querySelectorAll("h2, h3")];
for (const h of parts) {
	const name = h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\-_ ]/gu, "").replaceAll(" ", "-");
	h.id = name in taken ? `${name}-${taken[name]++}` : ((taken[name] = 1), name);
}
if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();

const toc = document.querySelector("[data-toc]");
const main = parts.filter((h) => h.tagName === "H2");
if (main.length > 2) {
	for (const h of main) toc.append(Object.assign(document.createElement("a"), { href: `#${h.id}`, textContent: h.textContent }));
	toc.hidden = false;
}

for (const pre of prose.querySelectorAll("pre")) {
	const box = document.createElement("div");
	box.className = "code";
	pre.replaceWith(box);
	box.append(pre);
	const code = pre.querySelector("code") ?? pre;
	const text = code.textContent.trimEnd();
	if (/language-(sh|bash|shell)/.test(code.className)) {
		code.replaceChildren(...text.split(/(^#.*$|\s#\s.*$)/m).map((s) => /^\s?\s*#/.test(s) ? Object.assign(document.createElement("span"), { className: "rem", textContent: s }) : s));
	}
	if (!navigator.clipboard) continue;
	const copy = Object.assign(document.createElement("button"), { type: "button", className: "copy", textContent: "Copy" });
	copy.addEventListener("click", async () => {
		await navigator.clipboard.writeText(text);
		copy.textContent = "Copied";
		setTimeout(() => { copy.textContent = "Copy"; }, 1500);
	});
	box.append(copy);
}

for (const table of prose.querySelectorAll("table")) {
	const box = document.createElement("div");
	box.className = "table";
	table.replaceWith(box);
	box.append(table);
}

const all = [...side.querySelectorAll("a")];
const here = all.findIndex((a) => a.hasAttribute("aria-current"));
const turn = document.querySelector("[data-turn]");
if (here >= 0) {
	if (here > 0) turn.append(Object.assign(document.createElement("a"), { href: all[here - 1].href, textContent: `← ${all[here - 1].textContent}` }));
	if (here < all.length - 1) turn.append(Object.assign(document.createElement("a"), { href: all[here + 1].href, textContent: `${all[here + 1].textContent} →`, className: here ? "" : "only-next" }));
}
