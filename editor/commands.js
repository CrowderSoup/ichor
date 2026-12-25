// What the buttons and the shortcuts do to the text.
import { startCompletion } from "@codemirror/autocomplete";
import { insertNewlineContinueMarkupCommand } from "@codemirror/lang-markdown";
import { EditorSelection } from "@codemirror/state";
import { pick } from "./blocks.js";
import { asBlock, around, blockPlace, inCode, treeOf } from "./markdown.js";
import { editLink } from "./links.js";
import { choose, insertPictures } from "./pictures.js";
import { focusCell, tableAt } from "./tables.js";

const START = /^(\s*)((?:> ?)*)(?:(#{1,6}) +|([-*+]) +|(\d{1,9}[.)]) +)?/;
const WORD = /[\p{L}\p{N}_’']/u;

const linesOf = (state) => {
  const lines = new Map();
  for (const { from, to } of state.selection.ranges) for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) lines.set(n, state.doc.line(n));
  return [...lines.values()];
};
const change = (view, changes, more = {}) => {
  const set = view.state.changes(changes);
  view.dispatch({ changes: set, selection: view.state.selection.map(set, 1), scrollIntoView: true, userEvent: "input", ...more });
  return true;
};

// --- Bold, italic, code ---

function wordAt(state, pos) {
  const line = state.doc.lineAt(pos);
  let from = pos - line.from;
  let to = from;
  while (from > 0 && WORD.test(line.text[from - 1])) from -= 1;
  while (to < line.text.length && WORD.test(line.text[to])) to += 1;
  return { from: line.from + from, to: line.from + to };
}

/** The words in a selection, line by line: marks don't go around a line break between paragraphs, or a list's bullet. */
function pieces(state, { from, to }) {
  const out = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
    const line = state.doc.line(n);
    let a = Math.max(from, line.from + START.exec(line.text)[0].length);
    let b = Math.min(to, line.to);
    while (a < b && /\s/.test(state.sliceDoc(a, a + 1))) a += 1;
    while (b > a && /\s/.test(state.sliceDoc(b - 1, b))) b -= 1;
    if (a < b) out.push({ from: a, to: b });
  }
  return out;
}

const wrap = (mark, name) => (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (main.empty && inCode(state, main.head) && name !== "InlineCode") return true;
  const span = main.empty ? wordAt(state, main.head) : main;
  const parts = main.empty ? [span] : pieces(state, main);
  if (!parts.length) return true;
  // Everything has it already, so it goes.
  const nodes = parts.map((part) => around(state, part.from, part.to, [name]));
  const changes = nodes.every(Boolean)
    ? nodes.flatMap((node) => {
        const marks = node.getChildren(name === "InlineCode" ? "CodeMark" : "EmphasisMark");
        return [marks[0], marks.at(-1)].map(({ from, to }) => ({ from, to }));
      })
    : parts.flatMap((part, i) => (nodes[i] ? [] : [{ from: part.from, insert: mark }, { from: part.to, insert: mark }]));
  const set = state.changes(changes);
  const grows = !nodes.every(Boolean);
  const selection = main.empty
    ? EditorSelection.cursor(set.mapPos(main.head, span.from === span.to ? -1 : main.head === span.from ? 1 : -1) + (grows && span.from === span.to ? mark.length : 0))
    : EditorSelection.range(set.mapPos(parts[0].from, 1), set.mapPos(parts.at(-1).to, -1));
  view.dispatch({ changes: set, selection, scrollIntoView: true, userEvent: "input" });
  return true;
};
export const bold = wrap("**", "StrongEmphasis");
export const italic = wrap("*", "Emphasis");
const inlineCode = wrap("`", "InlineCode");

export const code = (view) => {
  const { state } = view;
  const { main } = state.selection;
  const fenced = around(state, main.from, main.to, ["FencedCode"]);
  if (fenced) {
    const marks = fenced.getChildren("CodeMark");
    const first = state.doc.lineAt(marks[0].from);
    const last = marks.length > 1 ? state.doc.lineAt(marks.at(-1).from) : null;
    return change(view, [{ from: first.from, to: Math.min(first.to + 1, state.doc.length) }, ...(last ? [{ from: Math.max(last.from - 1, first.to), to: last.to }] : [])]);
  }
  const lines = linesOf(state);
  if (lines.length === 1 && lines[0].text.trim()) return inlineCode(view);
  const from = lines[0].from;
  const to = lines.at(-1).to;
  const text = state.sliceDoc(from, to);
  // More of them than the text has in a row
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length + 1)));
  view.dispatch({ changes: { from, to, insert: `${fence}\n${text}\n${fence}` }, selection: { anchor: from + fence.length + 1 + text.length }, scrollIntoView: true, userEvent: "input" });
  return true;
};

// --- Whole lines ---

/** Gives each line another start, or takes it off when all of them have it. */
const lineStart = (has, start) => (view) => {
  const { state } = view;
  if (inCode(state, state.selection.main.head)) return true;
  const all = linesOf(state);
  const lines = all.length > 1 ? all.filter((line) => line.text.trim()) : all;
  const parts = lines.map((line) => ({ line, found: START.exec(line.text) }));
  const on = parts.every(({ found }) => has(found));
  let count = 0;
  return change(
    view,
    parts.map(({ line, found }) => {
      const [whole, space, quotes] = found;
      const kept = space.length + quotes.length;
      return { from: line.from + kept, to: line.from + whole.length, insert: on ? "" : start(++count) };
    }),
  );
};
const heading = (level) => lineStart((found) => found[3]?.length === level, () => `${"#".repeat(level)} `);
export const headings = [1, 2, 3, 4].map(heading);
/** A heading, a smaller one, and back to text. The title is the largest. */
export const nextHeading = (view) => {
  const level = START.exec(view.state.doc.lineAt(view.state.selection.main.head).text)[3]?.length || 0;
  return headings[level === 2 ? 2 : level === 3 ? 2 : 1](view);
};
export const list = lineStart((found) => Boolean(found[4]), () => "- ");
export const numbers = lineStart((found) => Boolean(found[5]), (n) => `${n}. `);
export const quote = (view) => {
  const { state } = view;
  // Empty lines too: what is between two of them is one quote.
  const lines = linesOf(state);
  const on = lines.every((line) => /^\s*>/.test(line.text));
  return change(view, lines.map((line) => (on ? { from: line.from, to: line.from + /^\s*> ?/.exec(line.text)[0].length } : { from: line.from, insert: "> " })));
};

const goOn = insertNewlineContinueMarkupCommand({ nonTightLists: false });
/** Enter goes on with a list or a quote. On an empty line of one it ends it, with the empty line that this takes. */
export const enter = (view) => {
  const { state } = view;
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  const [whole, space, quotes, , bullet, number] = START.exec(line.text);
  const item = bullet || number;
  if (!main.empty || whole.length !== line.length || !(item || quotes) || inCode(state, main.head)) return goOn(view);
  if (item && space) return shallower(view);
  const kept = item ? quotes : "";
  const above = line.number > 1 ? state.doc.line(line.number - 1).text.slice(kept.length).trim() : "";
  const insert = above ? `${kept.trimEnd()}\n${kept}` : kept;
  view.dispatch({ changes: { from: line.from, to: line.to, insert }, selection: { anchor: line.from + insert.length }, scrollIntoView: true, userEvent: "input" });
  return true;
};

/** Lists go in and out with Tab. Everywhere else it leaves the text, as in any form. */
const shift = (inward) => (view) => {
  const { state } = view;
  const lines = linesOf(state);
  if (around(state, state.selection.main.head, state.selection.main.head, ["FencedCode"])) {
    if (inward) return change(view, lines.map((line) => ({ from: line.from, insert: "  " })));
    return change(view, lines.map((line) => ({ from: line.from, to: line.from + /^ {0,2}/.exec(line.text)[0].length })));
  }
  if (!lines.some((line) => START.exec(line.text)[4] || START.exec(line.text)[5])) return false;
  return change(
    view,
    lines.map((line) => {
      const [, space, , , , number] = START.exec(line.text);
      if (!inward) return { from: line.from, to: line.from + Math.min(space.length, number ? 3 : 2) };
      // It has to start where the text of the one above it does.
      const above = line.number > 1 ? START.exec(state.doc.line(line.number - 1).text) : null;
      const depth = above && (above[4] || above[5]) ? above[0].length : 0;
      return { from: line.from, insert: " ".repeat(Math.max(0, Math.min(depth - space.length, 4))) };
    }),
  );
};
export const deeper = shift(true);
export const shallower = shift(false);

export const lineBreak = (view) => {
  if (inCode(view.state, view.state.selection.main.head)) return false;
  view.dispatch(view.state.replaceSelection("\\\n"), { scrollIntoView: true, userEvent: "input" });
  return true;
};

// --- Things ---

const put = (view, text, cursor = text.length) => {
  const place = blockPlace(view.state, view.state.selection.main.to);
  const { insert, start } = asBlock(view.state.doc, place, text);
  view.dispatch({ changes: { from: place, insert }, selection: { anchor: start + cursor }, scrollIntoView: true, userEvent: "input" });
  return start;
};
export const rule = (view) => {
  const start = put(view, "---\n\n");
  view.dispatch({ selection: { anchor: Math.min(start + 5, view.state.doc.length) } });
  return true;
};
export const table = (view) => {
  const start = put(view, "|  |  |\n| --- | --- |\n|  |  |");
  // The cursor is still in it, which would show its source.
  const made = tableAt(view.state, start);
  if (!made) return true;
  pick(view, made);
  return focusCell(view, made, "first");
};
export const image = (view) => {
  choose((files) => insertPictures(view, files));
  return true;
};
export const link = (view) => editLink(view);
/** The menu of things to add, as when someone types / */
export const more = (view) => {
  const { head } = view.state.selection.main;
  const line = view.state.doc.lineAt(head);
  if (line.text.trim()) put(view, "/");
  else view.dispatch({ changes: { from: line.from, to: line.to, insert: "/" }, selection: { anchor: line.from + 1 }, userEvent: "input.type" });
  view.focus();
  return startCompletion(view);
};

export const commands = { bold, italic, heading: nextHeading, list, numbers, quote, link, code, image, table, rule, more };

/** Which of them are on where the cursor is */
export function active(state) {
  const { main } = state.selection;
  const on = new Set();
  const start = START.exec(state.doc.lineAt(main.head).text);
  if (start[3]) on.add("heading");
  const NAMES = { StrongEmphasis: "bold", Emphasis: "italic", InlineCode: "code", FencedCode: "code", Link: "link", Autolink: "link", BulletList: "list", OrderedList: "numbers", Blockquote: "quote" };
  for (let node = treeOf(state).resolveInner(main.from, main.empty ? -1 : 1); node; node = node.parent) if (NAMES[node.name] && node.to >= main.to) on.add(NAMES[node.name]);
  return on;
}
