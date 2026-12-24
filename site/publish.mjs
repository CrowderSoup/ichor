// Publishes the docs, and the theme of ichorproject.com, to an Ichor over MCP:
//
//     ICHOR_SITE=https://ichorproject.com ICHOR_TOKEN=... node site/publish.mjs [--theme]
//
// The token needs read, site and themes. Only pages that changed are written. The repo is the source: what is edited on
// the site is overwritten. With --theme the theme goes live as well.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";

const root = join(import.meta.dirname, "..");
const site = (process.env.ICHOR_SITE ?? "http://localhost:8787").replace(/\/$/, "");
const token = process.env.ICHOR_TOKEN;
const source = "https://github.com/CrowderSoup/ichor/blob/main/";
if (!token) {
	console.error("Set ICHOR_TOKEN to a token with read, site and themes. Make one under Connections, Apps and agents.");
	process.exit(2);
}

async function call(name, args) {
	for (;;) {
		const response = await fetch(`${site}/mcp`, {
			method: "POST",
			headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
		});
		const said = await response.text();
		if (response.status === 429 || /rate limit|too many/i.test(said.slice(0, 400))) {
			console.log("Waiting a minute: a token can only do so much in one.");
			await new Promise((go) => setTimeout(go, 61_000));
			continue;
		}
		if (!response.ok) throw new Error(`${name}: ${response.status} ${said.slice(0, 500)}`);
		const { result, error } = JSON.parse(said);
		if (error || result.isError) throw new Error(`${name}: ${error?.message ?? result.content[0].text}`);
		return result.structuredContent;
	}
}

/** What everyone sees takes two calls: a plan, and the same again with its token. */
async function confirmed(name, args) {
	const plan = await call(name, args);
	return plan.confirm_token ? call(name, { ...args, confirm_token: plan.confirm_token }) : plan;
}

const pages = new Map([["docs/README.md", "docs"]]);
for (const f of readdirSync(join(root, "docs")).sort()) if (f.endsWith(".md") && f !== "README.md") pages.set(`docs/${f}`, f.slice(0, -3));
for (const name of ["agent-guide", "theme-author-guide", "theme-spec"]) pages.set(`builtin/docs/${name}.md`, name);

/** Links between files become links between pages, and those to other files lead to the repo. */
function linked(text, file) {
	return text.replace(/\]\(([^)\s:]+)\)/g, (all, to) => {
		const [path, hash] = to.split("#");
		if (!path || path.startsWith("/")) return all;
		const target = normalize(join(dirname(file), path));
		return `](${pages.has(target) ? `/page/${pages.get(target)}/` : source + target}${hash ? `#${hash}` : ""})`;
	});
}

if (process.argv.includes("--theme")) {
	const folder = join(root, "site/theme");
	const meta = JSON.parse(readFileSync(join(folder, "theme.json"), "utf8"));
	const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
		const at = join(f.parentPath, f.name);
		return { path: relative(folder, at), content_base64: readFileSync(at).toString("base64") };
	});
	const { themes } = await call("list_themes", {});
	const known = themes.some((t) => t.slug === meta.slug);
	const note = "From the repo";
	const draft = known ? await call("save_theme_draft", { slug: meta.slug, files, mode: "replace", note }) : await call("create_theme", { slug: meta.slug, label: meta.label, files, note });
	console.log(`Theme saved. Preview: ${draft.preview_url}`);
	if (known) await confirmed("publish_theme", { slug: meta.slug }).catch((e) => { if (!/no draft|nothing/i.test(e.message)) throw e; });
	await confirmed("activate_theme", { slug: meta.slug }).catch((e) => { if (!/already/i.test(e.message)) throw e; });
	console.log("The theme is live.");
}

for (const [file, slug] of pages) {
	const text = readFileSync(join(root, file), "utf8");
	const title = /^# (.+)$/m.exec(text)[1].replaceAll("`", "");
	const content = linked(text.replace(/^# .+\n+/m, ""), file).trim();
	const plan = await call("upsert_page", { slug, title, content });
	if (plan.confirm_token) await call("upsert_page", { slug, title, content, confirm_token: plan.confirm_token });
	console.log(`${plan.confirm_token ? "published" : "unchanged"}  /page/${slug}/`);
}
