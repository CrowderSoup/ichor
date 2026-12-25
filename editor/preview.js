// Draws Markdown the way it will read. The text stays Markdown: marks such as ** and ## step aside, and come
// back where the cursor is. A picture on a line of its own and a table are things in the text (blocks.js), which never
// turn back into their source under someone's hands.
//
// It began as vJournal's live preview.
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { partsOf, readTable, treeOf, unescape } from "./markdown.js";
import { PictureWidget, inlinePicture } from "./pictures.js";
import { TableWidget } from "./tables.js";

class Bullet extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }
  eq(other) {
    return other.text === this.text;
  }
  toDOM() {
    const mark = document.createElement("span");
    mark.className = /\d/.test(this.text) ? "cm-bullet cm-number" : "cm-bullet";
    mark.textContent = this.text;
    return mark;
  }
  ignoreEvent() {
    return false;
  }
}

class Rule extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const line = document.createElement("span");
    line.className = "cm-rule";
    return line;
  }
  ignoreEvent() {
    return false;
  }
}

class Label extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }
  eq(other) {
    return other.text === this.text;
  }
  toDOM() {
    const label = document.createElement("span");
    label.className = "cm-label";
    label.textContent = this.text;
    return label;
  }
  ignoreEvent() {
    return false;
  }
}

const INLINE = { StrongEmphasis: "cm-strong", Emphasis: "cm-em", InlineCode: "cm-code" };
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?: {1,4}|$)/;
const hide = Decoration.replace({});
const dim = Decoration.mark({ class: "cm-mark" });

function draw(state, { focused }) {
  const { doc } = state;
  const items = [];
  const atoms = [];
  /** Pictures alone on their line, and tables */
  const blocks = [];
  /** Every picture, for what isn't described yet */
  const pictures = [];
  /** By line: how deep in lists it is, and whether an item starts there */
  const listed = new Map();
  const quoted = new Map();

  const touched = (from, to) => focused && state.selection.ranges.some((range) => range.from <= to && range.to >= from);
  const add = (decoration, from, to) => from < to && items.push(decoration.range(from, to));
  const mark = (name, from, to) => add(Decoration.mark({ class: name }), from, to);
  const line = (at, spec) => items.push(Decoration.line(spec).range(at));
  const eachLine = (from, to, act) => {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) act(doc.line(n));
  };
  const aside = (from, to, shown) => add(shown ? dim : hide, from, to);

  const references = new Set();
  const tree = treeOf(state);
  tree.iterate({
    enter: (node) => {
      if (node.name === "LinkReference") references.add(doc.sliceString(node.from, node.to).split("]:")[0].slice(1).toLowerCase());
    },
  });

  const block = (type, from, to, make) => {
    const { ranges } = state.selection;
    const inside = focused && ranges.length === 1 && ranges[0].empty && ranges[0].from >= from && ranges[0].from <= to;
    const selected = ranges.some((range) => !range.empty && range.from <= from && range.to >= to);
    const found = { type, from, to, open: inside };
    blocks.push(found);
    if (inside) return found;
    const drawn = Decoration.replace({ widget: make(selected), block: true }).range(from, to);
    items.push(drawn);
    atoms.push(drawn);
    return found;
  };

  const enter = (ref) => {
    const { name, from, to } = ref;
    const { node } = ref;

    if (name === "Image") {
      const parts = partsOf(state, node);
      if (!parts) return false;
      const picture = { ...parts, alt: unescape(parts.text) };
      pictures.push(picture);
      const own = doc.lineAt(from);
      if (own.text.trim() === doc.sliceString(from, to) && node.parent.name === "Paragraph") {
        Object.assign(block("picture", own.from, own.to, (selected) => new PictureWidget(picture.address, picture.alt, selected)), { picture });
        return false;
      }
      if (touched(from, to)) {
        dimLink(node);
        mark("cm-link", parts.label.from, parts.label.to);
      } else add(Decoration.replace({ widget: inlinePicture(picture.address, picture.alt) }), from, to);
      return false;
    }

    if (name === "Table") {
      const first = doc.lineAt(from);
      const last = doc.lineAt(to);
      if (node.parent.name === "Document" && first.text.trim() && last.number > first.number) {
        const table = readTable(doc.sliceString(first.from, last.to));
        Object.assign(block("table", first.from, last.to, (selected) => new TableWidget(table, selected)), { table });
      } else eachLine(from, to, (at) => line(at.from, { class: "cm-html" }));
      return false;
    }

    if (/^ATXHeading/.test(name)) {
      const at = doc.lineAt(from);
      const [open, close] = node.getChildren("HeaderMark");
      const text = Math.min(open.to + (/^[ \t]*/.exec(doc.sliceString(open.to, to))?.[0].length || 0), at.to);
      line(at.from, { class: `cm-heading cm-h${name.at(-1)}` });
      // They hang beside the text, which stays where it is.
      if (touched(at.from, at.to)) mark("cm-mark cm-hang", from, text);
      else add(hide, from, text);
      if (close) aside(close.from, close.to, touched(at.from, at.to));
      return;
    }
    if (/^SetextHeading/.test(name)) {
      eachLine(from, to, (at) => line(at.from, { class: `cm-heading cm-h${name.at(-1)}` }));
      return;
    }
    if (name === "HeaderMark") {
      if (/^Setext/.test(node.parent.name)) add(dim, from, to);
      return false;
    }

    if (name === "FencedCode" || name === "CodeBlock") {
      const start = doc.lineAt(from).number;
      const end = doc.lineAt(to).number;
      const closed = name === "FencedCode" && node.getChildren("CodeMark").length > 1;
      eachLine(from, to, (at) => {
        const fence = name === "FencedCode" && (at.number === start || (closed && at.number === end));
        line(at.from, { class: `cm-code-line${at.number === start ? " cm-first" : ""}${at.number === end ? " cm-last" : ""}` });
        if (!fence) return;
        const open = at.number === start;
        const left = open ? from : at.from + /^\s*/.exec(at.text)[0].length;
        if (touched(at.from, at.to)) add(dim, left, at.to);
        else add(Decoration.replace({ widget: new Label(open ? at.text.slice(left - at.from).replace(/^[`~]+/, "").trim() : "") }), left, at.to);
      });
      return false;
    }

    if (name === "HorizontalRule") {
      const at = doc.lineAt(from);
      if (touched(at.from, at.to)) add(dim, from, to);
      else add(Decoration.replace({ widget: new Rule() }), from, to);
      return false;
    }

    if (name === "Blockquote") {
      eachLine(from, to, (at) => quoted.set(at.from, (quoted.get(at.from) || 0) + 1));
      return;
    }
    if (name === "QuoteMark") {
      aside(from, to + (doc.sliceString(to, to + 1) === " " ? 1 : 0), touched(from, to));
      return false;
    }

    if (name === "ListItem") {
      let depth = 0;
      for (let up = node.parent; up; up = up.parent) if (/List$/.test(up.name)) depth += 1;
      const start = doc.lineAt(from);
      const inQuote = quoted.has(start.from);
      if (!inQuote) eachLine(from, to, (at) => listed.set(at.from, { depth, first: at.from === start.from }));
      const found = ITEM.exec(start.text);
      const sign = node.getChild("ListMark");
      const bullet = (text) => new Bullet(/\d/.test(text) ? text : "•");
      if (found && !inQuote) {
        const until = start.from + found[0].length;
        if (touched(start.from, sign.to)) mark("cm-mark cm-prefix", start.from, until);
        else add(Decoration.replace({ widget: bullet(found[2]) }), start.from, until);
      } else if (!touched(sign.from, sign.to)) {
        if (listed.has(start.from)) listed.set(start.from, { depth, first: false });
        add(Decoration.replace({ widget: bullet(doc.sliceString(sign.from, sign.to)) }), sign.from, Math.min(sign.to + 1, start.to));
      }
      return;
    }

    if (INLINE[name]) {
      const shown = touched(from, to);
      mark(INLINE[name], from, to);
      for (const sign of [...node.getChildren("EmphasisMark"), ...node.getChildren("CodeMark")]) aside(sign.from, sign.to, shown);
      return;
    }

    if (name === "Link") {
      const parts = partsOf(state, node);
      if (!parts) {
        // [this] is only a link when there is a line that says where to.
        const words = doc.sliceString(from, to);
        if (references.has((/\]\[(.+)\]$/.exec(words)?.[1] || words.replace(/^\[|\](\[\])?$/g, "")).toLowerCase())) mark("cm-link", from, to);
        return;
      }
      mark("cm-link", parts.label.from, parts.label.to);
      dimLink(node, touched(from, to));
      return;
    }
    if (name === "Autolink") {
      mark("cm-link", from, to);
      for (const sign of node.getChildren("LinkMark")) aside(sign.from, sign.to, touched(from, to));
      return false;
    }

    if (name === "Escape") return void aside(from, from + 1, touched(from, to));
    if (name === "HTMLTag" || name === "Comment" || name === "LinkReference") return mark("cm-tag", from, to), false;
    if (/^(HTML|Comment|ProcessingInstruction)Block$/.test(name)) return eachLine(from, to, (at) => line(at.from, { class: "cm-html" })), false;
  };

  /** The brackets and the address of a link or a picture */
  function dimLink(node, shown = true) {
    const [open, close] = node.getChildren("LinkMark");
    aside(open.from, open.to, shown);
    aside(close.from, node.to, shown);
  }

  tree.iterate({ enter });

  for (const [at, depth] of quoted) line(at, { class: depth > 1 ? "cm-quote cm-quote-deep" : "cm-quote" });
  for (const [at, { depth, first }] of listed) {
    if (blocks.some((one) => one.from <= at && one.to >= at && !one.open)) continue;
    line(at, { class: first ? "cm-item" : "cm-item-more", attributes: { style: `--depth: ${depth}` } });
    if (first) continue;
    const { text } = doc.lineAt(at);
    const space = /^\s*/.exec(text)[0].length;
    if (space < text.length && !touched(at, at + space - 1)) add(hide, at, at + space);
  }
  return { decorations: Decoration.set(items, true), atoms: Decoration.set(atoms, true), blocks, pictures };
}

export const focusChanged = StateEffect.define();
/** Between pressing the mouse and letting go nothing moves, or a selection would land somewhere else. */
export const pressed = StateEffect.define();

export const sheet = StateField.define({
  create: (state) => ({ focused: false, held: false, ...draw(state, { focused: false }) }),
  update(value, tr) {
    let { focused, held } = value;
    for (const effect of tr.effects) {
      if (effect.is(focusChanged)) focused = effect.value;
      if (effect.is(pressed)) held = effect.value;
    }
    const same = !tr.docChanged && (held || (!tr.selection && focused === value.focused && held === value.held && treeOf(tr.startState) === treeOf(tr.state)));
    if (same) return focused === value.focused && held === value.held ? value : { ...value, focused, held };
    return { focused, held, ...draw(tr.state, { focused }) };
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field, false)?.atoms || Decoration.none),
  ],
});

/** What is in the text, or nothing while its source is shown. */
export const sheetOf = (state) => state.field(sheet, false) || { blocks: [], pictures: [], focused: true, held: false };

const mouse = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (event.button !== 0) return false;
    view.dispatch({ effects: pressed.of(true) });
    const release = () => {
      removeEventListener("mouseup", release, true);
      removeEventListener("dragend", release, true);
      // After CodeMirror has made its selection
      setTimeout(() => view.dispatch({ effects: pressed.of(false) }));
    };
    addEventListener("mouseup", release, true);
    addEventListener("dragend", release, true);
    return false;
  },
});

export const preview = () => [sheet, mouse, EditorView.focusChangeEffect.of((_, focused) => focusChanged.of(focused))];
