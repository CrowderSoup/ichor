// Makes builtin/static/site_admin/js/text.js, the editor that posts and pages are written in, from editor/. The admin has
// no other build step: run this after changing anything there, and then `npm run embed`. dev/editor.test.mjs notices
// when it was forgotten.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
export const MADE = join(root, "builtin/static/site_admin/js/text.js");

export async function editor() {
	const { outputFiles } = await build({
		absWorkingDir: root,
		entryPoints: ["editor/index.js"],
		bundle: true,
		minify: true,
		format: "iife",
		target: ["chrome111", "firefox114", "safari16.4"],
		charset: "utf8",
		legalComments: "none",
		banner: { js: "// Made from editor/ by `npm run editor`. Don't edit. It contains CodeMirror and Lezer, whose license is in editor/LICENSE-CodeMirror." },
		write: false,
	});
	// Whole lines, and nothing that tools/embed.py couldn't write down
	return outputFiles[0].text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffc]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const text = await editor();
	writeFileSync(MADE, text);
	console.log(`text.js: ${Math.round(text.length / 1024)} KB`);
}
