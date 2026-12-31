// Pictures in the text: shown where they are, described right under them, and there from the moment someone drops them,
// while they are still on their way to the site.
import { isolateHistory, redo, undo } from "@codemirror/commands";
import { Facet, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { blockOf, leave, pick, remove, writeAfter } from "./blocks.js";
import { asAddress, asBlock, blockPlace, escape } from "./markdown.js";
import { sheetOf } from "./preview.js";

/** What the page does for the editor (index.js) */
export const host = Facet.define({ combine: (values) => values[0] || {} });

export const make = (tag, properties = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};
/** A button that leaves the cursor where it is */
export const button = (text, act, properties = {}) => {
  const element = make("button", { type: "button", textContent: text, ...properties });
  element.addEventListener("mousedown", (event) => event.preventDefault());
  element.addEventListener("click", (event) => {
    event.preventDefault();
    act(event);
  });
  return element;
};
/** A box as tall as its text */
export const fit = (box) => {
  if (CSS.supports("field-sizing", "content")) return;
  box.style.height = "auto";
  box.style.height = `${box.scrollHeight}px`;
};
/** What a box in a widget has in common with the text around it. It has no undo of its own, so that there is only one. */
export const boxKeys = (view, box) => {
  box.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || !["z", "y"].includes(key)) return;
    event.preventDefault();
    (key === "y" || event.shiftKey ? redo : undo)(view);
  });
  // The page hears about it from the text itself.
  for (const name of ["input", "change"]) box.addEventListener(name, (event) => event.stopPropagation());
};

// How large a picture was, so that drawing it again doesn't make the text jump
const sizes = new Map();

function picture(address, alt, view) {
  const image = make("img", { src: address, alt, draggable: false });
  const size = sizes.get(address);
  if (size) [image.width, image.height] = size;
  image.addEventListener("load", () => {
    if (image.naturalWidth) sizes.set(image.getAttribute("src"), [image.naturalWidth, image.naturalHeight]);
    view?.requestMeasure();
  });
  return image;
}

class InlinePicture extends WidgetType {
  constructor(address, alt) {
    super();
    Object.assign(this, { address, alt });
  }
  eq(other) {
    return other.address === this.address && other.alt === this.alt;
  }
  toDOM(view) {
    const image = picture(this.address, this.alt, view);
    image.className = "cm-inline-picture";
    return image;
  }
  ignoreEvent() {
    return false;
  }
}
export const inlinePicture = (address, alt) => new InlinePicture(address, alt);

const ASK = "Describe it for people who can't see it";

/** The line under a picture that says what is on it */
function description(view, value, { change, next, up }) {
  const box = make("textarea", { rows: 1, value, placeholder: ASK });
  box.setAttribute("aria-label", ASK);
  const label = make("label", { className: "cm-alt" }, make("span", { textContent: "Alt" }), box);
  const show = () => {
    label.classList.toggle("cm-missing", !box.value.trim());
    fit(box);
  };
  boxKeys(view, box);
  box.addEventListener("input", () => {
    show();
    change(box.value);
  });
  box.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const { selectionStart: at, selectionEnd: to } = box;
    if (event.key === "Enter" || (event.key === "ArrowDown" && at === to && at === box.value.length)) next(event.key === "Enter");
    else if (event.key === "Escape" || (event.key === "ArrowUp" && at === to && at === 0)) up();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  label.set = (text) => {
    // What is being typed differs from what is stored, by a space at its end or a line break.
    if (stored(box.value) !== stored(text)) box.value = text;
    show();
  };
  requestAnimationFrame(show);
  return label;
}
const stored = (text) => text.replace(/\s+/g, " ").trim();

export class PictureWidget extends WidgetType {
  constructor(address, alt, selected) {
    super();
    Object.assign(this, { address, alt, selected });
  }
  eq(other) {
    return other.address === this.address && other.alt === this.alt && other.selected === this.selected;
  }
  toDOM(view) {
    const figure = make("figure", { className: "cm-picture" });
    const image = picture(this.address, "", view);
    image.draggable = true;
    image.dataset.drag = "";
    const lost = make("p", { className: "cm-lost", hidden: true });
    image.addEventListener("error", () => {
      lost.textContent = `This picture can't be shown: ${image.getAttribute("src")}`;
      lost.hidden = false;
      view.requestMeasure();
    });
    image.addEventListener("load", () => (lost.hidden = true));
    const here = () => blockOf(view, figure);
    const acts = make("div", { className: "cm-acts" }, button("Replace", () => replacePicture(view, figure)), button("Remove", () => remove(view, here())));
    const frame = make("div", { className: "cm-frame" }, image, lost, acts);
    frame.addEventListener("click", (event) => event.target.closest("button") || pick(view, here()));
    const words = description(view, this.alt, {
      change: (text) => {
        const { from, to } = here().picture.label;
        view.dispatch({ changes: { from, to, insert: escape(stored(text)) }, userEvent: "input.type.alt" });
      },
      next: (enter) => {
        const block = here();
        // Several that came together are described one after the other.
        const following = sheetOf(view.state).blocks.find((one) => one.from > block.to);
        if (enter && following?.picture && !following.picture.alt && !view.state.sliceDoc(block.to, following.from).trim()) return describe(view, following.from);
        if (enter) writeAfter(view, block);
        else leave(view, block);
      },
      up: () => pick(view, here()),
    });
    figure.append(frame, words);
    figure.classList.toggle("cm-picked", this.selected);
    return figure;
  }
  updateDOM(figure) {
    const image = figure.querySelector("img");
    if (image.getAttribute("src") !== this.address) {
      image.removeAttribute("width");
      image.removeAttribute("height");
      image.src = this.address;
    }
    figure.classList.toggle("cm-picked", this.selected);
    figure.lastChild.set(this.alt);
    return true;
  }
  get estimatedHeight() {
    return sizes.has(this.address) ? Math.min(560, sizes.get(this.address)[1]) + 48 : 320;
  }
  ignoreEvent() {
    return true;
  }
}

/** Puts the cursor where the picture that starts at `from` is described. */
export function describe(view, from, at) {
  const reach = () => {
    const figure = [...view.contentDOM.querySelectorAll(".cm-picture")].find((one) => view.posAtDOM(one) === from);
    const box = figure?.querySelector("textarea");
    box?.focus({ preventScroll: at !== undefined });
    if (at !== undefined) box?.setSelectionRange(at, at);
    return Boolean(box);
  };
  if (reach()) return;
  // Too far away to be drawn yet
  view.dispatch({ effects: EditorView.scrollIntoView(from, { y: "center" }) });
  requestAnimationFrame(() => requestAnimationFrame(reach));
}

/** The next picture that nobody described, from the cursor on and then from the top */
export function describeNext(view) {
  const missing = undescribed(view.state);
  const next = missing.find((one) => one.from > view.state.selection.main.head) || missing[0];
  if (!next) return false;
  if (sheetOf(view.state).blocks.some((block) => block.picture && block.from <= next.from && block.to >= next.to)) describe(view, view.state.doc.lineAt(next.from).from);
  else {
    view.dispatch({ selection: { anchor: next.label.from }, scrollIntoView: true });
    view.focus();
  }
  return true;
}
export const undescribed = (state) => sheetOf(state).pictures.filter((one) => !one.alt.trim());

/** One more picture that is being replaced, or with -1 one less */
const replacing = StateEffect.define();
/** How many are */
export const replaced = StateField.define({
  create: () => 0,
  update: (count, tr) => tr.effects.reduce((sum, effect) => sum + (effect.is(replacing) ? effect.value : 0), count),
});

/** Asks for pictures. */
export function choose(use, multiple = true) {
  const input = make("input", { type: "file", accept: "image/*", multiple });
  input.addEventListener("change", () => input.files.length && use([...input.files]));
  input.click();
}

function replacePicture(view, figure) {
  choose(async ([file]) => {
    const { upload, toast } = view.state.facet(host);
    const address = blockOf(view, figure).picture.address;
    figure.classList.add("cm-busy");
    view.dispatch({ effects: replacing.of(1) });
    try {
      const { url } = await upload(file, () => {});
      const found = sheetOf(view.state).pictures.find((one) => one.address === address);
      if (found) view.dispatch({ changes: { ...found.url, insert: asAddress(url) }, annotations: isolateHistory.of("full"), userEvent: "input" });
    } catch (error) {
      toast({ level: "error", text: `${file.name}: ${error.message}` });
    } finally {
      view.dispatch({ effects: replacing.of(-1) });
      figure.classList.remove("cm-busy");
    }
  }, false);
}

// --- Pictures on their way ---

const add = StateEffect.define();
const change = StateEffect.define();
const drop = StateEffect.define();
/** Text that is put in after a waiting picture, not before it */
const stays = StateEffect.define();

/** By id: the file, and what someone wrote about it while it was on its way */
const files = new Map();
let lastId = 0;

class Waiting extends WidgetType {
  constructor(item) {
    super();
    this.item = item;
  }
  eq(other) {
    return other.item === this.item;
  }
  toDOM(view) {
    const { id, preview, name } = this.item;
    const kept = files.get(id);
    const image = make("img", { src: preview, alt: "" });
    image.addEventListener("load", () => view.requestMeasure());
    // Some, such as HEIC, only show once the site has them.
    image.addEventListener("error", () => image.replaceWith(make("p", { className: "cm-lost", textContent: name })));
    const figure = make("figure", { className: "cm-picture cm-waiting" }, make("div", { className: "cm-frame" }, image, make("div", { className: "cm-state" })));
    figure.dataset.waiting = id;
    figure.append(
      description(view, kept?.alt || "", {
        change: (text) => (kept.alt = text),
        next: (enter) => {
          const waiting = view.state.field(onTheirWay);
          const following = waiting[waiting.findIndex((one) => one.id === id) + 1];
          if (enter && following && !files.get(following.id).alt) return boxOf(view, following.id)?.focus();
          const { pos } = waiting.find((one) => one.id === id);
          view.dispatch({ changes: { from: pos, insert: "\n\n" }, selection: { anchor: pos + 2 }, effects: stays.of(null), userEvent: "input" });
          view.focus();
        },
        up: () => view.focus(),
      }),
    );
    this.updateDOM(figure, view);
    return figure;
  }
  updateDOM(figure, view) {
    const { id, name, progress, problem } = this.item;
    if (Number(figure.dataset.waiting) !== id) return false;
    figure.classList.toggle("cm-failed", Boolean(problem));
    const state = figure.querySelector(".cm-state");
    if (problem) {
      state.setAttribute("role", "alert");
      state.replaceChildren(make("span", { textContent: `${name}: ${problem}` }), button("Try again", () => send(view, id)), button("Remove", () => forget(view, id)));
    } else {
      if (!state.querySelector("progress")) state.replaceChildren(make("progress", { max: 1, ariaLabel: `Uploading ${name}` }));
      if (progress > 0 && progress < 1) state.firstChild.value = progress;
      else state.firstChild.removeAttribute("value");
    }
    return true;
  }
  get estimatedHeight() {
    return 320;
  }
  ignoreEvent() {
    return true;
  }
}

export const onTheirWay = StateField.define({
  create: () => [],
  update(list, tr) {
    let next = list;
    if (tr.docChanged && list.length) {
      const side = tr.effects.some((effect) => effect.is(stays)) ? -1 : 1;
      next = list.map((item) => ({ ...item, pos: tr.changes.mapPos(item.pos, side) }));
    }
    for (const effect of tr.effects) {
      if (effect.is(add)) next = [...next, effect.value];
      if (effect.is(change)) next = next.map((item) => (item.id === effect.value.id ? { ...item, ...effect.value } : item));
      if (effect.is(drop)) next = next.filter((item) => item.id !== effect.value);
    }
    return next;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (list) =>
      Decoration.set(
        list.map((item, i) => Decoration.widget({ widget: new Waiting(item), block: true, side: i + 1 }).range(item.pos)),
        true,
      ),
    ),
});

const boxOf = (view, id) => view.contentDOM.querySelector(`[data-waiting="${id}"] textarea`);

function forget(view, id) {
  const item = view.state.field(onTheirWay).find((one) => one.id === id);
  if (item) URL.revokeObjectURL(item.preview);
  files.delete(id);
  view.dispatch({ effects: drop.of(id) });
}

async function send(view, id) {
  const { file } = files.get(id);
  view.dispatch({ effects: change.of({ id, progress: 0, problem: "" }) });
  let answer;
  try {
    answer = await view.state.facet(host).upload(file, (progress) => view.dispatch({ effects: change.of({ id, progress }) }));
  } catch (error) {
    view.dispatch({ effects: change.of({ id, problem: error.message }) });
    return;
  }
  const item = view.state.field(onTheirWay).find((one) => one.id === id);
  if (!item) return; // taken out meanwhile
  const { asks } = files.get(id);
  const box = boxOf(view, id);
  const at = box && box === document.activeElement ? box.selectionStart : undefined;
  const { state } = view;
  const place = blockPlace(state, item.pos);
  const { insert, start } = asBlock(state.doc, place, `![${escape(stored(files.get(id).alt))}](${asAddress(answer.url)})`);
  const image = figureSize(view, id);
  if (image) sizes.set(asAddress(answer.url), image);
  // A cursor that waited there has the picture picked now, and doesn't end up inside of it.
  const { main } = state.selection;
  const selection = main.empty && main.head === place ? { anchor: start, head: start + insert.trim().length } : undefined;
  view.dispatch({ changes: { from: place, insert }, selection, effects: drop.of(id), annotations: isolateHistory.of("full"), userEvent: "input.upload" });
  if (at !== undefined || asks) describe(view, start, at ?? 0);
  URL.revokeObjectURL(item.preview);
  files.delete(id);
}
const figureSize = (view, id) => {
  const image = view.contentDOM.querySelector(`[data-waiting="${id}"] img`);
  return image?.naturalWidth ? [image.naturalWidth, image.naturalHeight] : null;
};

/** Puts pictures in the text, at the cursor or where they were dropped, and asks what is on them. */
export async function insertPictures(view, list, pos = view.state.selection.main.to) {
  const { toast } = view.state.facet(host);
  const pictures = list.filter((file) => file.type.startsWith("image/") || /\.(heic|heif|avif)$/i.test(file.name));
  if (pictures.length < list.length) toast({ level: "warning", text: "Only pictures can go in the text. Add other files under Content → Media." });
  if (!pictures.length) return;
  const place = blockPlace(view.state, pos);
  const ids = pictures.map((file) => {
    const id = ++lastId;
    files.set(id, { file, alt: "" });
    return id;
  });
  view.dispatch({
    effects: [
      ...ids.map((id, i) => add.of({ id, pos: place, name: pictures[i].name, preview: URL.createObjectURL(pictures[i]), progress: 0, problem: "" })),
      EditorView.scrollIntoView(place, { y: "center" }),
    ],
  });
  // One that arrives before its box is drawn is asked about once it is in the text.
  const first = files.get(ids[0]);
  first.asks = true;
  requestAnimationFrame(() => {
    const box = boxOf(view, ids[0]);
    if (!box) return;
    first.asks = false;
    box.focus();
  });
  // One at a time, so that they stay in order.
  for (const id of ids) if (files.has(id)) await send(view, id);
}

/** Whether pictures are on their way ("waiting"), or one didn't make it ("failed") */
export const arrival = (state) => {
  const list = state.field(onTheirWay);
  return state.field(replaced) || list.some((one) => !one.problem) ? "waiting" : list.length ? "failed" : "";
};
