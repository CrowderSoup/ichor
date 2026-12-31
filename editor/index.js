// The editor for posts and pages: Markdown that looks like what it will be. builtin/static/site_admin/js/text.js is made
// from this folder by `npm run editor`; the page around it is packages/desk/writer, which starts it in writer.js there.
//
// It sits on a <textarea>, which always holds the text, so that the form, autosave and everything else that knows about
// a textarea works as before.
//
//   const text = ichorText.mount(textarea, { tools, upload, find, toast, takesFiles, pictures })
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { deleteMarkupBackward } from "@codemirror/lang-markdown";
import { closeSearchPanel, findNext, findPrevious, openSearchPanel, search } from "@codemirror/search";
import { Annotation, Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, drawSelection, dropCursor, keymap, placeholder, tooltips } from "@codemirror/view";
import { blocks, dragging } from "./blocks.js";
import { bold, code, deeper, enter, headings, italic, lineBreak, link, list, numbers, quote, shallower } from "./commands.js";
import { follow, links } from "./links.js";
import { inCode, markdown } from "./markdown.js";
import { paste } from "./paste.js";
import { arrival, host, insertPictures, onTheirWay, replaced } from "./pictures.js";
import { preview } from "./preview.js";
import { atSelection, bar, covered, menu, plus } from "./tools.js";

const keys = [
  { key: "Mod-b", run: bold, preventDefault: true },
  { key: "Mod-i", run: italic, preventDefault: true },
  { key: "Mod-e", run: code, preventDefault: true },
  // Elsewhere in the admin this finds things (packages/desk/palette.blood).
  { key: "Mod-k", run: link, preventDefault: true, stopPropagation: true },
  ...headings.map((run, i) => ({ key: `Mod-Alt-${i + 1}`, run, preventDefault: true })),
  { key: "Mod-Shift-7", run: numbers, preventDefault: true },
  { key: "Mod-Shift-8", run: list, preventDefault: true },
  { key: "Mod-Shift-9", run: quote, preventDefault: true },
  // The browser only finds what is on the screen.
  { key: "Mod-f", run: openSearchPanel, scope: "editor search-panel" },
  { key: "F3", run: findNext, shift: findPrevious, scope: "editor search-panel", preventDefault: true },
  { key: "Escape", run: closeSearchPanel, scope: "editor search-panel" },
  { key: "Enter", run: enter },
  { key: "Shift-Enter", run: lineBreak },
  { key: "Backspace", run: deleteMarkupBackward },
  { key: "Tab", run: deeper },
  { key: "Shift-Tab", run: shallower },
  ...historyKeymap,
  ...defaultKeymap,
];

// With something selected, a mark goes around it.
const PAIRS = { "*": "*", _: "_", "`": "`", "[": "]", "(": ")", '"': '"' };
const surround = EditorView.inputHandler.of((view, _from, _to, text) => {
  const { state } = view;
  const { main, ranges } = state.selection;
  if (!PAIRS[text] || main.empty || ranges.length > 1 || inCode(state, main.from) || state.sliceDoc(main.from, main.to).includes("\n")) return false;
  view.dispatch({
    changes: [{ from: main.from, insert: text }, { from: main.to, insert: PAIRS[text] }],
    selection: { anchor: main.from + 1, head: main.to + 1 },
    userEvent: "input.type",
  });
  return true;
});

// Someone who writes "- " on a line that has one already only means the one.
const once = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== " " || from !== to) return false;
  const line = view.state.doc.lineAt(from);
  if (from !== line.to || !/^\s*(?:([-*+]) \1|\d+[.)] \d+[.)])$/.test(line.text)) return false;
  view.dispatch({ changes: { from: line.from + line.text.lastIndexOf(" ") + 1, to } });
  return true;
});

const outside = Annotation.define();
const SOURCE = "ichor-editor-source";

function mount(textarea, { tools, upload, find, toast, takesFiles = () => false, pictures = () => {} }) {
  const shown = new Compartment();
  const hint = new Compartment();
  const drawn = () => [preview(), blocks(), atSelection, plus];
  const plain = () => EditorView.editorAttributes.of({ class: "cm-source" });
  const takeFiles = (view, files, pos) => {
    if (!takesFiles(files)) insertPictures(view, files, pos);
  };
  const remembered = () => {
    try {
      return localStorage.getItem(SOURCE) === "1";
    } catch {
      return false;
    }
  };
  let isSource = remembered();
  const toggleSource = (view) => {
    isSource = !isSource;
    try {
      localStorage.setItem(SOURCE, isSource ? "1" : "0");
    } catch {}
    tools.querySelector("[data-source]").setAttribute("aria-pressed", isSource);
    view.dispatch({ effects: shown.reconfigure(isSource ? plain() : drawn()) });
  };
  tools.querySelector("[data-source]").setAttribute("aria-pressed", isSource);

  const tellTextarea = (update) => {
    textarea.value = update.state.doc.toString();
    if (!update.transactions.some((tr) => tr.annotation(outside))) textarea.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const box = document.createElement("div");
  box.className = "wb-text";
  const view = new EditorView({
    doc: textarea.value,
    selection: { anchor: textarea.value.length },
    extensions: [
      host.of({ upload, find, toast }),
      markdown(),
      shown.of(isSource ? plain() : drawn()),
      onTheirWay,
      replaced,
      links,
      menu,
      dragging(takeFiles),
      paste(takeFiles),
      follow,
      surround,
      once,
      history(),
      drawSelection(),
      dropCursor(),
      search({ top: false }),
      EditorView.lineWrapping,
      EditorState.languageData.of(() => [{ closeBrackets: { brackets: [] } }]),
      // On the page, so that what is typed there isn't part of the form.
      tooltips({
        parent: document.body,
        // Not over the bar, which has buttons too
        tooltipSpace: () => {
          const bar = tools.getBoundingClientRect();
          const isBelow = bar.top > innerHeight / 2;
          return { top: isBelow ? 0 : Math.max(0, bar.bottom), bottom: isBelow ? bar.top : innerHeight, left: 8, right: document.documentElement.clientWidth - 8 };
        },
      }),
      hint.of([]),
      bar(tools, toggleSource),
      covered(tools),
      Prec.default(keymap.of(keys)),
      EditorView.contentAttributes.of({ "aria-label": textarea.getAttribute("aria-label") || "Text", spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) tellTextarea(update);
        // After the text, which has the picture by then
        const how = arrival(update.state);
        if (how !== arrival(update.startState)) pictures(how);
      }),
    ],
  });
  box.append(view.dom);
  textarea.before(box);
  textarea.hidden = true;
  textarea.autocomplete = "off"; // or a browser fills in what was there before a reload, behind the editor's back

  const set = (value) => {
    const next = value.replace(/\r\n?/g, "\n");
    if (next === view.state.doc.toString()) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next }, selection: { anchor: next.length }, annotations: outside.of(true) });
  };
  // Something else wrote in the box: a script, or an extension.
  textarea.addEventListener("input", () => set(textarea.value));

  return {
    focus: () => view.focus(),
    hint: (words) => view.dispatch({ effects: hint.reconfigure(placeholder(words)) }),
    /** Lines at the end, as more of the list there if it ends with one */
    append: (lines) => {
      const { doc } = view.state;
      const text = doc.toString().trimEnd();
      const gap = text ? (/(^|\n)- [^\n]*$/.test(text) ? "\n" : "\n\n") : "";
      const insert = gap + lines.join("\n");
      view.dispatch({ changes: { from: text.length, to: doc.length, insert }, selection: { anchor: text.length + insert.length }, scrollIntoView: true, userEvent: "input" });
      view.focus();
    },
  };
}

window.ichorText = { mount };
