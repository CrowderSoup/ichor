// Markdown as the site reads it (app/site/markup.blood): CommonMark, and tables. What the site doesn't
// know, such as ~~this~~, isn't drawn here either, so nobody is surprised by what they publish.
import { commonmarkLanguage } from "@codemirror/lang-markdown";
import { Language, LanguageSupport, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Table } from "@lezer/markdown";

// It shares its data with CodeMirror's own Markdown, whose commands look for that.
export const siteMarkdown = new Language(commonmarkLanguage.data, commonmarkLanguage.parser.configure([Table]), [], "markdown");
export const markdown = () => new LanguageSupport(siteMarkdown);

/** The whole text, parsed. Posts are short enough for that. */
export const treeOf = (state) => ensureSyntaxTree(state, state.doc.length, 200) || syntaxTree(state);

/** The closest node around a range that has one of these names. */
export function around(state, from, to, names) {
  const tree = treeOf(state);
  for (const side of [1, -1]) {
    for (let node = tree.resolveInner(from, side); node; node = node.parent) {
      if (names.includes(node.name) && node.from <= from && node.to >= to) return node;
    }
  }
  return null;
}
export const inCode = (state, pos) => Boolean(around(state, pos, pos, ["FencedCode", "CodeBlock", "InlineCode", "HTMLBlock"]));

/** The paragraph, list, quote or the like that a place is in, or null on an empty line. */
export function topBlock(state, pos) {
  for (let node = treeOf(state).topNode.firstChild; node; node = node.nextSibling) {
    if (node.from <= pos && node.to >= pos) return node;
    if (node.from > pos) break;
  }
  return null;
}

/** What to insert at `pos` so that `text` is a block of its own there, with an empty line on both sides. */
export function asBlock(doc, pos, text) {
  const before = doc.sliceString(Math.max(0, pos - 2), pos);
  const after = doc.sliceString(pos, pos + 2);
  const lead = !before || before === "\n\n" ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const tail = !after || after === "\n\n" ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return { insert: lead + text + tail, start: pos + lead.length };
}

/** Where a block goes for someone whose cursor is at `pos`: right there in a paragraph, and after anything else. */
export function blockPlace(state, pos) {
  const block = topBlock(state, pos);
  if (!block || pos === block.from) return pos;
  return block.name === "Paragraph" ? pos : state.doc.lineAt(block.to).to;
}

const MARKS = /\\([!-/:-@[-`{-~])/g;
export const unescape = (text) => text.replace(MARKS, "$1");
/** Text that means only itself. An underscore inside a word does so already. */
export const escape = (text) =>
  text.replace(/[\\`*[\]<]/g, "\\$&").replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_");

/** An address that can stand between brackets. */
export const asAddress = (url) => url.trim().replace(/[\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/** What an Image or a Link node says: its text, its address, and where in the text those are. */
export function partsOf(state, node) {
  const marks = node.getChildren("LinkMark");
  const url = node.getChild("URL");
  const close = marks[1];
  if (!url || !close) return null;
  const from = marks[0].to;
  const to = close.from;
  return {
    from: node.from,
    to: node.to,
    label: { from, to },
    url: { from: url.from, to: url.to },
    text: state.sliceDoc(from, to),
    address: state.sliceDoc(url.from, url.to).replace(/^<|>$/g, ""),
  };
}

// --- Tables ---

/** The cells of a row, as `cells_of` in markup.blood has them: a | in code or after a \ is part of one. */
export function cellsOf(line, edged = true) {
  let row = line.trim();
  if (edged) {
    row = row.replace(/^\|/, "");
    if (/(?<!\\)(\\\\)*\|$/.test(row)) row = row.slice(0, -1);
  }
  const cells = [];
  let from = 0;
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\") i += 1;
    else if (row[i] === "`") {
      const ticks = /^`+/.exec(row.slice(i))[0];
      const rest = row.slice(i + ticks.length);
      const end = new RegExp(`(?<!\`)${ticks}(?!\`)`).exec(rest);
      i += ticks.length - 1 + (end ? end.index + ticks.length : 0);
    } else if (row[i] === "|") {
      cells.push(row.slice(from, i).trim());
      from = i + 1;
    }
  }
  cells.push(row.slice(from).trim());
  return cells;
}

export function readTable(text) {
  const lines = text.split("\n").filter((line) => line.trim());
  const edged = /^\s*\|/.test(lines[0]) || /\|\s*$/.test(lines[0]);
  const [head, rule, ...rows] = lines.map((line) => cellsOf(line, edged));
  const aligns = head.map((_, i) => {
    const dashes = rule?.[i] || "";
    return dashes.endsWith(":") ? (dashes.startsWith(":") ? "center" : "right") : dashes.startsWith(":") ? "left" : "";
  });
  return { rows: [head, ...rows].map((row) => head.map((_, i) => row[i] || "")), aligns };
}

/** A cell's text without what would end it. */
export const asCell = (text) => {
  let out = "";
  let code = false;
  const line = text.replace(/\s*\n\s*/g, " ");
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\" && !code) out += line[i] + (line[++i] ?? "\\");
    else {
      if (line[i] === "`") code = !code && line.indexOf("`", i + 1) > 0;
      out += line[i] === "|" && !code ? "\\|" : line[i];
    }
  }
  return out;
};

export function writeTable({ rows, aligns }) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const rule = aligns.map((align) => ({ left: ":---", center: ":---:", right: "---:" })[align] || "---");
  return [line(rows[0]), line(rule), ...rows.slice(1).map(line)].join("\n");
}

// --- A line of Markdown, drawn ---

const TAGS = { StrongEmphasis: "strong", Emphasis: "em", InlineCode: "code", Link: "span", Autolink: "span" };
const HIDDEN = ["EmphasisMark", "CodeMark", "LinkMark", "URL", "LinkTitle", "HTMLTag"];

export function drawInline(text) {
  // The dot keeps it from being read as a list or a heading, as on the site.
  const source = `.${text}`;
  const draw = (node, into) => {
    let at = node.from;
    const plain = (to) => to > at && into.append(source.slice(at, to));
    for (let child = node.firstChild; child; child = child.nextSibling) {
      plain(child.from);
      at = child.to;
      if (child.name === "Escape") into.append(source.slice(child.from + 1, child.to));
      else if (child.name === "Image") into.append(Object.assign(document.createElement("img"), { src: /\]\(<?([^\s)>]*)/.exec(source.slice(child.from, child.to))?.[1] || "", alt: "" }));
      else if (child.name === "URL" && node.name === "Autolink") into.append(source.slice(child.from, child.to));
      else if (!HIDDEN.includes(child.name)) {
        const element = document.createElement(TAGS[child.name] || "span");
        if (/ink$/.test(child.name) && child.getChild("URL")) element.className = "cm-link";
        else if (/ink$/.test(child.name)) {
          into.append(source.slice(child.from, child.to));
          continue;
        }
        draw(child, element);
        into.append(element);
      }
    }
    plain(node.to);
    return into;
  };
  const whole = document.createDocumentFragment();
  const paragraph = siteMarkdown.parser.parse(source).topNode.firstChild;
  if (paragraph) draw(paragraph, whole);
  const first = whole.firstChild;
  if (first?.nodeType === 3) first.data = first.data.slice(1);
  return whole;
}
