// Where the commands are found: the bar above the text, a small one at what is selected, and a menu for /.
import { acceptCompletion, autocompletion } from "@codemirror/autocomplete";
import { Prec, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, showTooltip } from "@codemirror/view";
import { picked } from "./blocks.js";
import { active, commands, headings } from "./commands.js";
import { links } from "./links.js";
import { inCode } from "./markdown.js";
import { button, describeNext, make, undescribed } from "./pictures.js";
import { sheet, sheetOf } from "./preview.js";

// --- What / offers ---

const THINGS = [
  ["Image", "from this device", "picture photo upload", commands.image],
  ["Heading", "##", "title h2", headings[1]],
  ["Small heading", "###", "subtitle h3", headings[2]],
  ["List", "-", "bullets unordered", commands.list],
  ["Numbered list", "1.", "ordered numbers", commands.numbers],
  ["Quote", ">", "blockquote", commands.quote],
  ["Code", "```", "block fence", commands.code],
  ["Table", "| |", "grid rows columns", commands.table],
  ["Divider", "---", "line rule hr", commands.rule],
  ["Link", "Ctrl+K", "address url", commands.link],
].map(([name, detail, words, act], i) => ({
  label: `${name} ${words}`,
  displayLabel: name,
  detail,
  boost: -i,
  apply: (view, _, from, to) => {
    view.dispatch({ changes: { from: from - 1, to }, userEvent: "input.complete" });
    act(view);
  },
}));

const slash = (context) => {
  const line = context.state.doc.lineAt(context.pos);
  const typed = /^(\s*(?:> ?|[-*+] +|\d+[.)] +)*)\/([a-z ]*)$/i.exec(line.text.slice(0, context.pos - line.from));
  if (!typed || inCode(context.state, context.pos)) return null;
  return { from: line.from + typed[1].length + 1, options: THINGS, validFor: /^[a-z ]*$/i };
};

export const menu = [
  autocompletion({ override: [slash], icons: false, interactionDelay: 0, tooltipClass: () => "wb-float cm-menu" }),
  // It comes before the keys that go through a list.
  Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
];

class Plus extends WidgetType {
  eq() {
    return true;
  }
  toDOM(view) {
    const plus = button("+", () => {
      view.focus();
      commands.more(view);
    }, { className: "cm-plus", title: "Add something (/)", ariaLabel: "Add something", tabIndex: -1 });
    return plus;
  }
  ignoreEvent() {
    return true;
  }
}
/** Beside the empty line that someone is on: what could go there */
export const plus = EditorView.decorations.compute([sheet, "selection"], (state) => {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  if (!sheetOf(state).focused || !main.empty || line.length || inCode(state, main.head)) return Decoration.none;
  return Decoration.set(Decoration.widget({ widget: new Plus(), side: -1 }).range(line.from));
});

// --- At a selection ---

const SHOWN = [
  ["bold", "B", "Bold"],
  ["italic", "I", "Italic"],
  ["code", "‹›", "Code"],
  ["link", "Link", "Link"],
  ["heading", "H", "Heading"],
  ["quote", "”", "Quote"],
];
const bubble = (view) => {
  const buttons = SHOWN.map(([name, text, label]) => button(text, () => commands[name](view), { title: label, ariaLabel: label, className: `cm-do-${name}` }));
  const dom = make("div", { className: "wb-float cm-bubble" }, ...buttons);
  dom.setAttribute("role", "toolbar");
  dom.setAttribute("aria-label", "Selected text");
  const update = () => {
    const on = active(view.state);
    SHOWN.forEach(([name], i) => buttons[i].setAttribute("aria-pressed", on.has(name)));
  };
  update();
  return { dom, update, offset: { x: 0, y: 6 } };
};
/** Phones show a menu of their own there. */
const hasMouse = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
export const atSelection = StateField.define({
  create: () => null,
  update(value, tr) {
    const { state } = tr;
    const { main, ranges } = state.selection;
    const { focused, held } = sheetOf(state);
    const shown = focused && !held && !main.empty && ranges.length === 1 && hasMouse() && !picked(state) && !state.field(links).range && state.sliceDoc(main.from, main.to).trim() && !inCode(state, main.from);
    if (!shown) return null;
    return value?.pos === main.from ? value : { pos: main.from, above: true, create: bubble };
  },
  provide: (field) => showTooltip.from(field),
});

// --- The bar ---

const WORDS = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;
const countWords = (text) => (text.replace(/\]\([^)\s]*(\s"[^"]*")?\)|<[^>\n]+>|^```.*$/gm, " ").match(WORDS) || []).length;

/** The page's own bar (packages/desk/writer.blood), which also says how long the text is and which pictures aren't described */
export const bar = (element, toggleSource) =>
  ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.view = view;
        this.buttons = [...element.querySelectorAll("[data-md]")];
        this.count = element.querySelector("[data-count]");
        this.missing = element.querySelector("[data-undescribed]");
        this.source = element.querySelector("[data-source]");
        element.hidden = false;
        element.addEventListener("mousedown", (event) => event.preventDefault()); // keep the selection
        element.addEventListener("click", (event) => {
          const name = event.target.closest("[data-md]")?.dataset.md;
          if (name) {
            // Not after: a link or a table takes the cursor itself.
            view.focus();
            commands[name](view);
          } else if (event.target.closest("[data-undescribed]")) describeNext(view);
          else if (event.target.closest("[data-source]")) {
            toggleSource(view);
            view.focus();
          }
        });
        this.show();
        this.tell();
        this.follow();
      }
      update(update) {
        if (update.docChanged) {
          clearTimeout(this.timer);
          this.timer = setTimeout(() => this.tell(), 200);
        }
        if (update.docChanged || update.selectionSet || update.focusChanged) this.show();
        if (update.focusChanged) element.classList.toggle("wb-typing", update.view.hasFocus);
      }
      show() {
        const on = this.view.hasFocus ? active(this.view.state) : new Set();
        for (const one of this.buttons) one.setAttribute("aria-pressed", on.has(one.dataset.md));
      }
      tell() {
        const words = countWords(this.view.state.doc.toString());
        const minutes = Math.round(words / 230);
        this.count.textContent = words ? `${words.toLocaleString()} word${words === 1 ? "" : "s"}` : "";
        this.count.title = minutes > 1 ? `About ${minutes} minutes to read` : "";
        const missing = undescribed(this.view.state).length;
        this.missing.hidden = !missing;
        this.missing.textContent = `${missing} to describe`;
        this.missing.title = missing === 1 ? "A picture has no description. Go to it." : `${missing} pictures have no description. Go to the next one.`;
      }
      /** It stays under the bar at the top, and on a phone above the keyboard. */
      follow() {
        const top = document.querySelector(".wb-wbar");
        const place = () => {
          const seen = window.visualViewport;
          element.style.setProperty("--top", `${top?.offsetHeight || 0}px`);
          element.style.setProperty("--keyboard", `${seen ? Math.max(0, innerHeight - seen.height - seen.offsetTop) : 0}px`);
        };
        this.watch = new ResizeObserver(place);
        if (top) this.watch.observe(top);
        for (const name of ["resize", "scroll"]) window.visualViewport?.addEventListener(name, place);
        place();
      }
    },
  );

/** What covers the text at the top and the bottom, so that the cursor isn't brought there. Only as much as really is over
 * it: what floats at the cursor is hidden within these too. */
export const covered = (element) =>
  EditorView.scrollMargins.of((view) => {
    const own = view.scrollDOM.getBoundingClientRect();
    const bar = document.querySelector(".wb-wbar")?.offsetHeight || 0;
    const isBelow = getComputedStyle(element).position === "fixed";
    const top = bar + (isBelow ? 0 : element.offsetHeight) + 8;
    const bottom = isBelow ? element.offsetHeight + 12 : 20;
    const within = (value, most) => Math.min(Math.max(value, 0), most);
    return { top: within(top - own.top, top), bottom: within(own.bottom - (innerHeight - bottom), bottom) };
  });
