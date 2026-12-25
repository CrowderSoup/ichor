// Links: Ctrl+K asks for an address, or finds something on this site by its name. With the cursor in a link, a small
// card says where it goes.
import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, showTooltip } from "@codemirror/view";
import { around, asAddress, escape, partsOf } from "./markdown.js";
import { button, host, make } from "./pictures.js";
import { sheetOf } from "./preview.js";

const ask = StateEffect.define();
const close = StateEffect.define();

const linkAt = (state, from, to = from) => around(state, from, to, ["Link", "Autolink"]);
const urlOf = (state, node) => (node.name === "Autolink" ? state.sliceDoc(node.from + 1, node.to - 1) : partsOf(state, node)?.address);

const EMAIL = /^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i;
/** What someone typed as an address, or "" when it isn't one */
export function addressOf(typed) {
  const text = typed.trim();
  if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(text) || /^[/#]\S*$/.test(text)) return text;
  if (EMAIL.test(text)) return `mailto:${text}`;
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(:\d+)?([/?#]\S*)?$/u.test(text) ? `https://${text}` : "";
}

function apply(view, { from, to }, address, name) {
  const { state } = view;
  const url = asAddress(address);
  const old = linkAt(state, from, to);
  const parts = old?.name === "Link" && partsOf(state, old);
  let change;
  if (parts) change = { from: parts.url.from, to: parts.url.to, insert: url };
  else if (old) change = { from: old.from, to: old.to, insert: `<${url}>` };
  else {
    // A link stays within its paragraph.
    const text = state.sliceDoc(from, to).split(/\n\s*\n/)[0].trimEnd();
    const start = from + /^\s*/.exec(text)[0].length;
    const words = text.trim() || escape(name || "");
    change = { from: start, to: from + text.length, insert: words ? `[${words}](${url})` : /^\w+:/.test(url) ? `<${url}>` : `[${url}](${url})` };
  }
  const end = parts ? parts.to + url.length - (parts.url.to - parts.url.from) : change.from + change.insert.length;
  view.dispatch({ changes: change, selection: { anchor: end }, effects: close.of(null), scrollIntoView: true, userEvent: "input" });
  view.focus();
}

function unlink(view, node) {
  const { state } = view;
  const text = node.name === "Autolink" ? urlOf(state, node) : partsOf(state, node).text;
  view.dispatch({ changes: { from: node.from, to: node.to, insert: text }, effects: close.of(null), userEvent: "input" });
  view.focus();
}

/** Where a link goes, for someone whose cursor is in it */
const card = () => (view) => {
  const dom = make("div", { className: "wb-float cm-link-card" });
  const show = () => {
    const node = linkAt(view.state, view.state.selection.main.head);
    const url = node && urlOf(view.state, node);
    if (!url || dom.dataset.url === url) return;
    dom.dataset.url = url;
    const open = make("a", { href: url, target: "_blank", rel: "noopener", textContent: url.replace(/^https?:\/\/(www\.)?/, "") });
    // An address from the text is only opened when it is one.
    if (!addressOf(url)) open.removeAttribute("href");
    dom.replaceChildren(open, button("Change", () => editLink(view)), button("Unlink", () => unlink(view, linkAt(view.state, view.state.selection.main.head))));
  };
  show();
  return { dom, update: show };
};

/** Asks where a link should go. */
const question = (range, url) => (view) => {
  const { find } = view.state.facet(host);
  const input = make("input", { type: "text", value: url, placeholder: "Paste an address, or find something of yours", autocomplete: "off", spellcheck: false });
  input.setAttribute("aria-label", "Where the link goes");
  const list = make("ul", { hidden: true });
  const dom = make("div", { className: "wb-float cm-link-ask" }, input, list);
  let found = [];
  let chosen = 0;
  let latest = 0;
  let timer;
  const end = (focus = true) => {
    view.dispatch({ effects: close.of(null) });
    if (focus) view.focus();
  };
  const current = () => view.state.field(links).range || range;
  const draw = () => {
    list.hidden = !found.length;
    list.replaceChildren(
      ...found.map((item, i) => {
        const row = make("li", {}, button(item.label, () => apply(view, current(), item.url, item.label)));
        row.firstChild.append(make("span", { textContent: item.hint }));
        row.classList.toggle("cm-chosen", i === chosen);
        return row;
      }),
    );
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const words = input.value.trim();
    const asked = ++latest;
    if (words.length < 2 || addressOf(words)) {
      found = [];
      return draw();
    }
    timer = setTimeout(async () => {
      const results = await find(words).catch(() => []);
      if (asked !== latest) return;
      [found, chosen] = [results, 0];
      draw();
    }, 150);
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      const address = addressOf(input.value);
      if (!input.value.trim()) {
        const node = linkAt(view.state, current().from, current().to);
        if (node) unlink(view, node);
        else end();
      } else if (address) apply(view, current(), address);
      else if (found[chosen]) apply(view, current(), found[chosen].url, found[chosen].label);
      else input.classList.add("cm-wrong");
    } else if (event.key === "Escape") end();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (found.length) chosen = (chosen + (event.key === "ArrowDown" ? 1 : -1) + found.length) % found.length;
      draw();
    } else return void input.classList.remove("cm-wrong");
    event.preventDefault();
    event.stopPropagation();
  });
  dom.addEventListener("focusout", (event) => {
    if (!dom.contains(event.relatedTarget) && document.hasFocus()) setTimeout(() => view.state.field(links).range && !dom.contains(document.activeElement) && end(false));
  });
  return {
    dom,
    mount: () => {
      input.focus();
      input.select();
    },
  };
};

const showCard = card();
/** The link that is asked about (`range`), or the one the cursor is in */
export const links = StateField.define({
  create: () => ({ range: null, tooltip: null }),
  update(value, tr) {
    let { range, tooltip } = value;
    if (range && tr.docChanged) range = { from: tr.changes.mapPos(range.from, 1), to: tr.changes.mapPos(range.to, -1) };
    for (const effect of tr.effects) {
      if (effect.is(ask)) {
        range = effect.value.range;
        tooltip = { create: question(range, effect.value.url) };
      }
      if (effect.is(close)) range = tooltip = null;
    }
    const { state } = tr;
    if (range) return { range, tooltip: { pos: Math.min(range.from, state.doc.length), above: false, create: tooltip.create } };
    const { main } = state.selection;
    const { focused, held } = sheetOf(state);
    const node = focused && !held && main.empty && linkAt(state, main.head);
    // One that is being typed isn't finished before the cursor has left it.
    if (!node || !urlOf(state, node) || (tr.docChanged && !value.tooltip)) return value.tooltip ? { range: null, tooltip: null } : value;
    if (value.tooltip?.create === showCard && value.tooltip.pos === node.from) return value;
    return { range: null, tooltip: { pos: node.from, above: false, create: showCard } };
  },
  provide: (field) => showTooltip.from(field, (value) => value.tooltip),
});

export function editLink(view) {
  const { state } = view;
  const { main } = state.selection;
  const node = linkAt(state, main.from, main.to);
  const range = node ? { from: node.from, to: node.to } : { from: main.from, to: main.to };
  view.dispatch({ effects: ask.of({ range, url: (node && urlOf(state, node)) || addressOf(state.sliceDoc(range.from, range.to)) }) });
  return true;
}

// Ctrl and a click follow a link, as they do elsewhere.
export const follow = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!(event.ctrlKey || event.metaKey) || !event.target.closest?.(".cm-link")) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const node = pos !== null && linkAt(view.state, pos);
    const url = node && urlOf(view.state, node);
    if (!url || !addressOf(url)) return false;
    event.preventDefault();
    window.open(url, "_blank", "noopener");
    return true;
  },
});
