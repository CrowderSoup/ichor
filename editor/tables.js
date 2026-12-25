// Tables are filled in where they stand. Each cell is a box of Markdown, and Tab goes on to the next.
import { WidgetType } from "@codemirror/view";
import { blockOf, leave, pick, remove, writeAfter } from "./blocks.js";
import { asCell, drawInline, writeTable } from "./markdown.js";
import { boxKeys, button, make } from "./pictures.js";
import { sheetOf } from "./preview.js";

const inCell = (text) => asCell(text).trim();

/** Writes a table back, changing only what differs. */
function write(view, dom, table) {
  const { from, to } = blockOf(view, dom);
  const old = view.state.sliceDoc(from, to);
  const text = writeTable(table);
  if (text === old) return;
  let start = 0;
  while (start < old.length && old[start] === text[start]) start += 1;
  let end = 0;
  while (end < Math.min(old.length, text.length) - start && old.at(-1 - end) === text.at(-1 - end)) end += 1;
  view.dispatch({ changes: { from: from + start, to: to - end, insert: text.slice(start, text.length - end) }, userEvent: "input.type.table" });
}

const copy = ({ rows, aligns }) => ({ rows: rows.map((row) => [...row]), aligns: [...aligns] });

export class TableWidget extends WidgetType {
  constructor(table, selected) {
    super();
    Object.assign(this, { table, selected, key: JSON.stringify(table) });
  }
  eq(other) {
    return other.key === this.key && other.selected === this.selected;
  }
  toDOM(view) {
    const dom = make("div", { className: "cm-table" });
    const table = make("table");
    /** The cell that was last written in: [row, column] */
    dom.at = [0, 0];
    dom.table = this.table;
    const act = (name, change) =>
      button(name, () => {
        const next = copy(dom.table);
        const at = change(next, ...dom.at) || dom.at;
        write(view, dom, next);
        openCell(dom, ...at);
      });
    const NEXT = { "": "center", left: "center", center: "right", right: "" };
    dom.append(
      make("div", { className: "cm-table-scroll" }, table),
      make(
        "div",
        { className: "cm-acts" },
        act("+ Row", (t, row) => void t.rows.splice(row + 1, 0, t.aligns.map(() => "")) || [row + 1, 0]),
        act("+ Column", (t, row, column) => {
          t.rows.forEach((cells) => cells.splice(column + 1, 0, ""));
          t.aligns.splice(column + 1, 0, "");
          return [row, column + 1];
        }),
        act("Align", (t, row, column) => void (t.aligns[column] = NEXT[t.aligns[column]])),
        act("− Row", (t, row, column) => {
          if (t.rows.length > 1) t.rows.splice(row, 1);
          return [Math.min(row, t.rows.length - 1), column];
        }),
        act("− Column", (t, row, column) => {
          if (t.aligns.length === 1) return;
          t.rows.forEach((cells) => cells.splice(column, 1));
          t.aligns.splice(column, 1);
          return [row, Math.max(0, column - 1)];
        }),
        button("Remove table", () => remove(view, blockOf(view, dom))),
      ),
    );
    dom.addEventListener("mousedown", (event) => {
      if (event.target.closest("button, textarea")) return;
      event.preventDefault();
      const cell = event.target.closest("td, th");
      if (cell) openCell(dom, cell.parentNode.rowIndex, cell.cellIndex);
      else pick(view, blockOf(view, dom));
    });
    dom.edit = (row, column) => edit(view, dom, row, column);
    fill(dom, this.table);
    dom.classList.toggle("cm-picked", this.selected);
    return dom;
  }
  updateDOM(dom) {
    dom.table = this.table;
    dom.classList.toggle("cm-picked", this.selected);
    fill(dom, this.table);
    return true;
  }
  get estimatedHeight() {
    return this.table.rows.length * 42 + 20;
  }
  ignoreEvent() {
    return true;
  }
}

/** Draws the cells that say something else now. The one someone is in keeps its box. */
function fill(dom, { rows, aligns }) {
  const table = dom.querySelector("table");
  while (table.rows.length > rows.length) table.deleteRow(-1);
  rows.forEach((cells, r) => {
    const row = table.rows[r] || table.insertRow();
    while (row.cells.length > cells.length) row.deleteCell(-1);
    cells.forEach((text, c) => {
      const cell = row.cells[c] || row.appendChild(document.createElement(r ? "td" : "th"));
      cell.style.textAlign = aligns[c];
      const box = cell.querySelector("textarea");
      if (box) {
        if (inCell(box.value) !== text) box.value = text;
        cell.firstChild.textContent = `${box.value}\u200b`;
      } else if (cell.dataset.text !== text || !cell.firstChild) {
        const words = make("div");
        words.append(drawInline(text), "\u200b");
        cell.replaceChildren(words);
      }
      cell.dataset.text = text;
    });
  });
}

function edit(view, dom, r, c, end = true) {
  const cell = dom.querySelector("table").rows[r]?.cells[c];
  if (!cell) return;
  dom.at = [r, c];
  const open = cell.querySelector("textarea");
  if (open) return open.focus();
  const box = make("textarea", { rows: 1, value: cell.dataset.text });
  box.setAttribute("aria-label", `${r ? `Row ${r}` : "Heading"}, column ${c + 1}`);
  // The words stay underneath, to keep the cell as large as they are.
  cell.replaceChildren(make("div", { textContent: `${box.value}\u200b` }), box);
  cell.classList.add("cm-writing");
  boxKeys(view, box);
  const { rows, aligns } = dom.table;
  const go = (row, column) => {
    if (row < 0) return leave(view, blockOf(view, dom), false);
    if (row >= dom.table.rows.length) return leave(view, blockOf(view, dom));
    dom.edit(row, column);
  };
  const addRow = () => {
    const next = copy(dom.table);
    next.rows.push(aligns.map(() => ""));
    write(view, dom, next);
  };
  box.addEventListener("input", () => {
    const next = copy(dom.table);
    next.rows[r][c] = inCell(box.value);
    write(view, dom, next);
    cell.firstChild.textContent = `${box.value}\u200b`;
  });
  box.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const { selectionStart: at, selectionEnd: to, value } = box;
    const width = aligns.length;
    const height = dom.table.rows.length;
    const still = at === to && !event.shiftKey;
    if (event.key === "Tab" && event.shiftKey) go(c ? r : r - 1, c ? c - 1 : width - 1);
    else if (event.key === "Tab") {
      if (c === width - 1 && r === height - 1) addRow();
      go(c < width - 1 ? r : r + 1, (c + 1) % width);
    } else if (event.key === "Enter") {
      // Enter in an empty last row is how someone says that the table is done.
      if (r > 1 && r === height - 1 && dom.table.rows[r].every((text) => !text)) {
        const next = copy(dom.table);
        next.rows.pop();
        write(view, dom, next);
        writeAfter(view, blockOf(view, dom));
      } else {
        if (r === height - 1) addRow();
        go(r + 1, c);
      }
    } else if (event.key === "Escape") pick(view, blockOf(view, dom));
    else if (event.key === "ArrowUp" && still && at === 0) go(r - 1, c);
    else if (event.key === "ArrowDown" && still && at === value.length) go(r + 1, c);
    else if (event.key === "ArrowLeft" && still && at === 0) go(c ? r : r - 1, c ? c - 1 : width - 1);
    else if (event.key === "ArrowRight" && still && at === value.length) go(c < width - 1 ? r : r + 1, (c + 1) % width);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  box.addEventListener("blur", () => {
    if (!cell.isConnected) return;
    cell.classList.remove("cm-writing");
    const words = make("div");
    words.append(drawInline(cell.dataset.text), "\u200b");
    cell.replaceChildren(words);
  });
  box.focus();
  if (end) box.setSelectionRange(box.value.length, box.value.length);
}
const openCell = (dom, row, column) => dom.edit(row, column);

/** Goes into a table's first or last row. */
export function focusCell(view, block, which) {
  const dom = [...view.contentDOM.querySelectorAll(".cm-table")].find((one) => view.posAtDOM(one) === block.from);
  if (!dom) return pick(view, block), true;
  openCell(dom, which === "first" ? 0 : dom.table.rows.length - 1, 0);
  dom.scrollIntoView({ block: "nearest" });
  return true;
}
export const tableAt = (state, pos) => sheetOf(state).blocks.find((block) => block.table && block.from <= pos && block.to >= pos);
