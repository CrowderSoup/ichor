// Pictures and tables are things in the text. The cursor doesn't go into one, it picks the whole of it; from there the
// arrows go on, Enter writes below it, and Backspace takes it out. They can be dragged somewhere else.
import { ChangeSet, EditorState, Prec } from "@codemirror/state";
import { EditorView, ViewPlugin, keymap } from "@codemirror/view";
import { asBlock, treeOf } from "./markdown.js";
import { focusChanged, sheetOf } from "./preview.js";
import { focusCell } from "./tables.js";

const blockAt = (state, pos) => sheetOf(state).blocks.find((block) => block.from <= pos && block.to >= pos);
/** The block that is picked, if one is */
export function picked(state) {
  const { ranges, main } = state.selection;
  return ranges.length === 1 && !main.empty ? sheetOf(state).blocks.find((block) => block.from === main.from && block.to === main.to) : undefined;
}
/** The block that a widget's element stands for */
export const blockOf = (view, dom) => blockAt(view.state, view.posAtDOM(dom));
export const pick = (view, block) => {
  view.dispatch({ selection: { anchor: block.from, head: block.to }, scrollIntoView: true });
  view.focus();
};

// A cursor that would end up in a block picks it. One that got there by typing stays, until it goes elsewhere.
const whole = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged || !(tr.selection || tr.effects.some((effect) => effect.is(focusChanged) && effect.value))) return tr;
  const { main, ranges } = tr.newSelection;
  const block = ranges.length === 1 && main.empty && blockAt(tr.startState, main.head);
  return block ? [tr, { selection: { anchor: block.from, head: block.to } }] : tr;
});

/** Puts the cursor before or after a block, on a line that is made if there is none. */
export function leave(view, block, forward = true) {
  const { doc } = view.state;
  view.focus();
  if (forward ? block.to < doc.length : block.from > 0) {
    view.dispatch({ selection: { anchor: forward ? block.to + 1 : block.from - 1 }, scrollIntoView: true });
  } else if (forward) view.dispatch({ changes: { from: block.to, insert: "\n\n" }, selection: { anchor: block.to + 2 }, scrollIntoView: true, userEvent: "input" });
  else view.dispatch({ changes: { from: 0, insert: "\n\n" }, selection: { anchor: 0 }, scrollIntoView: true, userEvent: "input" });
  return true;
}

/** A new paragraph right after a block, with the cursor in it */
export function writeAfter(view, block) {
  const { doc } = view.state;
  view.focus();
  // An empty line that waits there will do.
  const next = doc.lineAt(block.to).number + 2;
  const waits = next <= doc.lines && !doc.line(next).text.trim() && !doc.line(next - 1).text.trim();
  if (waits) view.dispatch({ selection: { anchor: doc.line(next).from }, scrollIntoView: true });
  else view.dispatch({ changes: { from: block.to, insert: "\n\n" }, selection: { anchor: block.to + 2 }, scrollIntoView: true, userEvent: "input" });
  return true;
}

/** The change that takes out a block and the empty line after it (or before it, at the end) */
function without(doc, { from, to }) {
  const after = /^\n{0,2}/.exec(doc.sliceString(to, to + 2))[0].length;
  if (after) return { from, to: to + after };
  return { from: from - /\n{0,2}$/.exec(doc.sliceString(Math.max(0, from - 2), from))[0].length, to };
}
export function remove(view, block) {
  const change = without(view.state.doc, block);
  view.dispatch({ changes: change, selection: { anchor: change.from }, scrollIntoView: true, userEvent: "delete" });
  view.focus();
  return true;
}

const onPicked = (act) => (view) => {
  const block = picked(view.state);
  return block ? act(view, block) : false;
};
/** Up and down stop at a block, where CodeMirror would go past it. */
const vertical = (forward) => (view) => {
  const block = picked(view.state);
  if (block) return block.type === "table" ? focusCell(view, block, forward ? "first" : "last") : leave(view, block, forward);
  const { main } = view.state.selection;
  if (!main.empty) return false;
  const { head } = view.moveVertically(main, forward);
  const between = sheetOf(view.state).blocks.filter((one) => !one.open && (forward ? one.from > main.head && one.from <= head : one.to < main.head && one.to >= head));
  const next = forward ? between[0] : between.at(-1);
  if (!next) return false;
  if (next.type === "table") return focusCell(view, next, forward ? "first" : "last");
  pick(view, next);
  return true;
};

const keys = keymap.of([
  { key: "ArrowDown", run: vertical(true) },
  { key: "ArrowUp", run: vertical(false) },
  { key: "ArrowRight", run: onPicked((view, block) => leave(view, block, true)) },
  { key: "ArrowLeft", run: onPicked((view, block) => leave(view, block, false)) },
  { key: "Enter", run: onPicked((view, block) => (block.type === "table" ? focusCell(view, block, "first") : writeAfter(view, block))) },
  { key: "Backspace", run: onPicked(remove) },
  { key: "Delete", run: onPicked(remove) },
]);

// Typing with a picture picked goes on below it. It would be gone otherwise.
const typing = EditorView.inputHandler.of((view, from, to, text) => {
  const block = picked(view.state);
  if (!block) return false;
  writeAfter(view, block);
  view.dispatch(view.state.replaceSelection(text), { userEvent: "input.type" });
  return true;
});

const below = EditorView.domEventHandlers({
  mousedown(event, view) {
    const last = sheetOf(view.state).blocks.at(-1);
    const { length } = view.state.doc;
    if (!last || last.to !== length || event.clientY < view.documentTop + view.lineBlockAt(length).bottom) return false;
    event.preventDefault();
    return writeAfter(view, last);
  },
});

/** The gap between two blocks that is closest to a height on the screen */
function gapAt(view, clientY) {
  const { state } = view;
  const y = clientY - view.documentTop;
  let last = { pos: 0, top: 0 };
  for (let node = treeOf(state).topNode.firstChild; node; node = node.nextSibling) {
    const first = view.lineBlockAt(node.from);
    const end = view.lineBlockAt(node.to);
    if (y < (first.top + end.bottom) / 2) return { pos: first.from, top: first.top };
    last = { pos: state.doc.lineAt(node.to).to, top: end.bottom };
  }
  return last;
}

/** Dragging a block, or files from elsewhere: a line shows where it would go. */
export const dragging = (takeFiles) =>
  ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.view = view;
        this.held = null;
        this.line = Object.assign(document.createElement("div"), { className: "cm-drop-line", hidden: true });
        view.scrollDOM.append(this.line);
        this.listeners = { dragstart: this.start, dragover: this.over, dragleave: this.left, drop: this.drop, dragend: this.end };
        // Before CodeMirror, which doesn't hear what happens in a widget.
        for (const [name, act] of Object.entries(this.listeners)) view.dom.addEventListener(name, act, true);
      }
      destroy() {
        for (const [name, act] of Object.entries(this.listeners)) this.view.dom.removeEventListener(name, act, true);
        this.line.remove();
      }
      start = (event) => {
        const dom = event.target.closest?.("[data-drag]");
        if (!dom) return;
        event.stopPropagation();
        this.held = blockOf(this.view, dom);
        if (!this.held) return;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.clearData();
        event.dataTransfer.setData("text/plain", this.view.state.sliceDoc(this.held.from, this.held.to));
      };
      isOurs = (event) => this.held || [...(event.dataTransfer?.types || [])].includes("Files");
      over = (event) => {
        if (!this.isOurs(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = this.held ? "move" : "copy";
        const gap = gapAt(this.view, event.clientY);
        this.line.hidden = false;
        this.line.style.top = `${gap.top + this.view.documentTop - this.view.scrollDOM.getBoundingClientRect().top}px`;
      };
      left = (event) => {
        if (!this.view.dom.contains(event.relatedTarget)) this.line.hidden = true;
      };
      end = () => {
        this.held = null;
        this.line.hidden = true;
      };
      drop = (event) => {
        if (!this.isOurs(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const { view, held } = this;
        const { pos } = gapAt(view, event.clientY);
        const files = [...event.dataTransfer.files];
        this.end();
        if (!held) return takeFiles(view, files, pos);
        if (pos >= held.from && pos <= held.to) return;
        const { state } = view;
        const text = state.sliceDoc(held.from, held.to);
        const gone = state.changes(without(state.doc, held));
        const rest = gone.apply(state.doc);
        const { insert, start } = asBlock(rest, gone.mapPos(pos), text);
        const put = ChangeSet.of({ from: gone.mapPos(pos), insert }, rest.length);
        view.dispatch({ changes: gone.compose(put), selection: { anchor: start, head: start + text.length }, userEvent: "move.drop" });
        view.focus();
      };
    },
  );

export const blocks = () => [whole, Prec.high(keys), typing, below];
