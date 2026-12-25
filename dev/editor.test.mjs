import assert from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { asAddress, asBlock, asCell, blockPlace, cellsOf, escape, markdown, readTable, unescape, writeTable } from "../editor/markdown.js";
import { MADE, editor } from "../tools/editor.mjs";

test("the editor that is served is the one in editor/", async () => {
	assert.equal(readFileSync(MADE, "utf8"), await editor(), "run `npm run editor` and then `npm run embed`");
	const embedded = readFileSync(new URL("../app/builtin.blood", import.meta.url), "utf8");
	assert(embedded.includes(readFileSync(MADE, "utf8").slice(-200).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "$$$$").replace(/\n/g, "\\n")), "run `npm run embed`");
});

test("text means itself, and comes back", () => {
	for (const text of ["A [red] one", "2*3*4", "snake_case and _this_", "back\\slash", "`code`", "a <b>"]) assert.equal(unescape(escape(text)), text);
	assert.equal(escape("snake_case"), "snake_case");
	assert.equal(asAddress(" https://a.example/x (y) "), "https://a.example/x%20%28y%29");
});

test("rows have the cells that the site makes of them", () => {
	assert.deepEqual(cellsOf("| a | b |"), ["a", "b"]);
	assert.deepEqual(cellsOf("| `a|b` | c\\|d |"), ["`a|b`", "c\\|d"]);
	assert.deepEqual(cellsOf("|  | x |"), ["", "x"]);
	assert.equal(asCell("a|b `c|d`"), "a\\|b `c|d`");
	assert.equal(asCell("ends with \\"), "ends with \\\\");
	const table = "| a | b |\n| :--- | ---: |\n| 1 |  |";
	assert.deepEqual(readTable(table), { rows: [["a", "b"], ["1", ""]], aligns: ["left", "right"] });
	assert.equal(writeTable(readTable(table)), table);
});

test("a block has an empty line on both sides, and no more", () => {
	const put = (text, at = text.indexOf("|")) => {
		const state = EditorState.create({ doc: text.replace("|", ""), extensions: [markdown()] });
		const place = blockPlace(state, at);
		const { insert } = asBlock(state.doc, place, "X");
		return state.doc.sliceString(0, place) + insert + state.doc.sliceString(place);
	};
	assert.equal(put("|"), "X");
	assert.equal(put("a\n\n|\n\nb"), "a\n\nX\n\nb");
	assert.equal(put("a|"), "a\n\nX");
	assert.equal(put("one |two"), "one \n\nX\n\ntwo");
	assert.equal(put("- a|\n- b\n\nc"), "- a\n- b\n\nX\n\nc");
	assert.equal(put("## a|b\n\nc"), "## ab\n\nX\n\nc");
});
