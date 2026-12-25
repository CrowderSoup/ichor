// What comes from elsewhere: pictures go up, formatted text becomes Markdown, and an address makes a link.
import { isolateHistory } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { picked, writeAfter } from "./blocks.js";
import { addressOf } from "./links.js";
import { asAddress, asBlock, asCell, blockPlace, escape, inCode, writeTable } from "./markdown.js";

const SKIPPED = ["SCRIPT", "STYLE", "HEAD", "META", "LINK", "TITLE", "TEMPLATE", "NOSCRIPT", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SVG", "IFRAME", "OBJECT"];
const BLOCKS = ["P", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "NAV", "FIGURE", "FIGCAPTION", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "DL", "DT", "DD", "BLOCKQUOTE", "PRE", "HR", "TABLE", "DETAILS", "SUMMARY", "BODY"];
const FORMATTED = "a[href], b, strong, em, i, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre, code, table, img, hr, [style*='font-weight'], [style*='italic']";

/** Marks go right around the words, and space at the ends stays outside. */
const inside = (text, mark) => {
  const words = text.trim();
  return words ? text.replace(words, () => `${mark}${words}${mark}`) : text;
};
const isElement = (node) => node.nodeType === 1 && !SKIPPED.includes(node.tagName.toUpperCase());
const isBlock = (node) => isElement(node) && (BLOCKS.includes(node.tagName) || [...node.children].some(isBlock));

function inlineOf(node) {
  if (node.nodeType === 3) return escape(node.data.replace(/[\s\u00a0]+/g, " "));
  if (!isElement(node)) return "";
  const text = () => [...node.childNodes].map(inlineOf).join("");
  switch (node.tagName) {
    case "BR":
      return "\n";
    case "CODE":
    case "KBD":
    case "SAMP":
    case "TT": {
      const words = node.textContent.trim();
      const ticks = "`".repeat(Math.max(0, ...[...words.matchAll(/`+/g)].map(([found]) => found.length)) + 1);
      return words && `${ticks}${ticks.length > 1 ? " " : ""}${words}${ticks.length > 1 ? " " : ""}${ticks}`;
    }
    case "IMG": {
      const source = node.getAttribute("src") || "";
      return /^https?:/.test(source) ? `![${escape(node.alt.replace(/\s+/g, " "))}](${asAddress(source)})` : "";
    }
    case "A": {
      const words = text();
      const address = addressOf(node.getAttribute("href") || "");
      if (!address || !words.trim() || address.startsWith("#")) return words;
      if (node.textContent.trim() === address) return `<${asAddress(address)}>`;
      return words.replace(words.trim(), () => `[${words.trim()}](${asAddress(address)})`);
    }
  }
  // Documents from Google and Word say it with styles. Theirs also have a <b> that isn't bold.
  const { fontWeight, fontStyle } = node.style;
  const isBold = fontWeight ? fontWeight === "bold" || Number(fontWeight) >= 600 : ["B", "STRONG"].includes(node.tagName);
  const isItalic = fontStyle ? fontStyle === "italic" : ["I", "EM", "CITE"].includes(node.tagName);
  let words = text();
  if (isItalic && !node.parentElement?.closest("em, i, cite")) words = inside(words, "*");
  if (isBold && !node.parentElement?.closest("b:not([style*='normal']), strong, h1, h2, h3, h4, h5, h6, th")) words = inside(words, "**");
  return words;
}

const tidy = (text) =>
  text
    .replace(/ *\n */g, "\n")
    .trim()
    .replace(/\n+/g, "\\\n")
    // What a line may not start with, if it isn't meant
    .replace(/^(#{1,6} |[-+] |> ?)/gm, "\\$1")
    .replace(/^(\d{1,9})([.)] )/gm, "$1\\$2");
const oneLine = (node) => inlineOf(node).replace(/\s+/g, " ").trim();
const indent = (text, by) => text.replace(/\n(?=.)/g, `\n${by}`);

function blocksOf(node) {
  const out = [];
  let run = "";
  const flush = () => {
    const text = tidy(run);
    if (text) out.push(text);
    run = "";
  };
  for (const child of node.childNodes) {
    if (!isBlock(child)) {
      run += inlineOf(child);
      continue;
    }
    flush();
    out.push(...blockOf(child));
  }
  flush();
  return out;
}

function blockOf(node) {
  const { tagName } = node;
  if (/^H[1-6]$/.test(tagName)) {
    const text = oneLine(node);
    // The largest is the title.
    return text ? [`${"#".repeat(Math.max(2, Number(tagName[1])))} ${text}`] : [];
  }
  switch (tagName) {
    case "HR":
      return ["---"];
    case "PRE": {
      const text = node.textContent.replace(/^\n|\s+$/g, "");
      const language = /\blang(?:uage)?-([\w+-]+)/.exec(`${node.className} ${node.querySelector("code")?.className || ""}`)?.[1] || "";
      const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length + 1)));
      return text ? [`${fence}${language}\n${text}\n${fence}`] : [];
    }
    case "BLOCKQUOTE": {
      const text = blocksOf(node).join("\n\n");
      return text ? [text.replace(/^(?=.)/gm, "> ").replace(/^$/gm, ">")] : [];
    }
    case "UL":
    case "OL": {
      let n = Number(node.getAttribute("start")) || 1;
      const items = [];
      for (const child of node.children) {
        // Some put a list next to the item it belongs to, and not in it.
        if (["UL", "OL"].includes(child.tagName) && items.length) {
          const by = " ".repeat(/^\S+ /.exec(items.at(-1))[0].length);
          items[items.length - 1] += `\n${by}${indent(blockOf(child).join("\n"), by)}`;
          continue;
        }
        const sign = tagName === "OL" ? `${n++}. ` : "- ";
        const by = " ".repeat(sign.length);
        const parts = blocksOf(child);
        const text = parts.reduce((all, part, i) => all + (i ? (/^([-*+]|\d+[.)]) /.test(part) ? "\n" : "\n\n") : "") + part, "");
        if (text) items.push(sign + indent(text, by));
      }
      return items.length ? [items.join("\n")] : [];
    }
    case "TABLE": {
      const rows = [...node.rows].map((row) => [...row.cells].map((cell) => asCell(oneLine(cell))));
      const width = Math.max(0, ...rows.map((row) => row.length));
      if (width < 2 || rows.length < 2) return rows.flat().filter(Boolean);
      return [writeTable({ rows: rows.map((row) => Array.from({ length: width }, (_, i) => row[i] || "")), aligns: Array(width).fill("") })];
    }
  }
  return blocksOf(node);
}

/** HTML as blocks of Markdown, or null when there is no formatting in it that matters */
export function fromHtml(html) {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  if (!body.querySelector(FORMATTED)) return null;
  // Plain text that a browser showed
  if (body.children.length === 1 && body.firstElementChild.tagName === "PRE") return null;
  const blocks = blocksOf(body);
  return blocks.length ? blocks : null;
}

const plain = (view, text) => view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input.paste" });

export const paste = (takeFiles) =>
  EditorView.domEventHandlers({
    paste(event, view) {
      const data = event.clipboardData;
      if (!data) return false;
      const text = data.getData("text/plain");
      const files = [...data.files];
      // Word and spreadsheets send a picture of the text along.
      if (files.length && !text.trim()) {
        event.preventDefault();
        takeFiles(view, files);
        return true;
      }
      const block = picked(view.state);
      if (block) writeAfter(view, block);
      const { state } = view;
      const { main } = state.selection;
      if (inCode(state, main.from)) return false;

      const words = text.trim();
      const isAddress = /^https?:\/\/\S+$/i.test(words);
      if (isAddress && !main.empty) {
        const chosen = state.sliceDoc(main.from, main.to);
        if (!/\n\s*\n/.test(chosen) && !addressOf(chosen) && chosen.trim()) {
          event.preventDefault();
          view.dispatch({ changes: { from: main.from, to: main.to, insert: `[${chosen}](${asAddress(words)})` }, selection: { anchor: main.from + chosen.length + asAddress(words).length + 4 }, userEvent: "input.paste" });
          return true;
        }
      }
      const before = state.sliceDoc(Math.max(0, main.from - 1), main.from);
      if (isAddress && (!before || /\s/.test(before))) {
        event.preventDefault();
        plain(view, words);
        // The site only makes a link of an address in < >. Undo gives back the address alone.
        const address = asAddress(words);
        view.dispatch({ changes: { from: main.from, to: main.from + words.length, insert: `<${address}>` }, selection: { anchor: main.from + address.length + 2 }, annotations: isolateHistory.of("full"), userEvent: "input" });
        return true;
      }

      const html = data.getData("text/html");
      if (!html || isAddress || data.types.includes("vscode-editor-data")) return false;
      const parts = fromHtml(html);
      if (!parts) return false;
      event.preventDefault();
      if (parts.length === 1 && !/^(#|[-*+] |\d+[.)] |>|\||```|---)/.test(parts[0])) {
        plain(view, /^\s/.test(text) ? ` ${parts[0]}` : parts[0]);
        return true;
      }
      if (!main.empty) view.dispatch(state.replaceSelection(""), { userEvent: "delete" });
      const place = blockPlace(view.state, view.state.selection.main.head);
      const { insert, start } = asBlock(view.state.doc, place, parts.join("\n\n"));
      view.dispatch({ changes: { from: place, insert }, selection: { anchor: start + parts.join("\n\n").length }, scrollIntoView: true, userEvent: "input.paste" });
      return true;
    },
  });
