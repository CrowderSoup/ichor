// The reader: opening posts, saying something back, and getting around with the keyboard.
(() => {
  const page = document.querySelector("[data-reader]");
  if (!page) return;
  const { send, pushToast, broken } = window.siteAdmin;
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const itemOf = (element) => element.closest("[data-id]");
  const make = (tag, className, text = "") => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  };
  const button = (label, run, className = "") => {
    const element = make("button", className, label);
    element.type = "button";
    element.addEventListener("click", run);
    return element;
  };

  // A picture that can't be had: a face becomes a letter, and others go away
  const lost = (image) => {
    if (image.dataset.initial) image.replaceWith(make("span", image.className, image.dataset.initial));
    else if (image.matches(".rd-thumb")) {
      image.closest("[data-closed]").classList.add("rd-bare");
      image.closest(".rd-item").classList.remove("rd-wide");
      image.remove();
    } else if (image.closest(".rd-body")) image.hidden = true;
  };
  document.addEventListener("error", (event) => event.target.matches?.("img") && lost(event.target), true);
  all("img", page).forEach((image) => image.complete && image.currentSrc && !image.naturalWidth && lost(image));

  // Sending. An answer that can be undone comes with how, and `back` puts the page right after that.
  // Without a connection it waits on this device. Doing the opposite of what waits cancels it.
  const outbox = window.ichorOutbox;
  const DID = { like: "Like", keep: "Keep", repost: "Repost", bookmark: "Bookmark", reply: "Reply", sites: "See less of them" };
  const wait = async (url, fields, back, about) => {
    const kind = url.match(/\/(sites|like|keep|repost|bookmark|reply)\//)?.[1];
    try {
      const had = await outbox.get(url);
      if (had && had.on !== fields.on && kind !== "reply") {
        await outbox.remove(url);
        pushToast({ text: "Cancelled. It hadn't gone out." });
        return { ok: true };
      }
      const what = `${fields.on === "0" ? "Take back: " : ""}${DID[kind]}`;
      await outbox.put({ id: url, url, fields: Object.entries(fields), on: fields.on, what, title: about, said: fields.content });
      pushToast({ text: "Saved here. It goes out when your site can be reached.", undo: back && (async () => (await outbox.remove(url), back())) });
      return { ok: true, waits: true };
    } catch {
      broken();
      return null;
    }
  };
  const act = async (url, fields, back, about = "") => {
    const data = new FormData();
    Object.entries(fields).forEach(([name, value]) => data.set(name, value));
    try {
      const answer = await send(url, data);
      if (!answer.ok) {
        pushToast(answer);
        return null;
      }
      const { undo } = answer;
      pushToast({ ...answer, undo: undo && back && (async () => (await act(undo.url, undo.fields)) && back()) });
      document.dispatchEvent(new Event("reader:changed"));
      return answer;
    } catch {
      return wait(url, fields, back, about);
    }
  };
  const actOn = (item, what, fields, back) => act(`/admin/reader/posts/${item.dataset.id}/${what}/`, fields, back, item.dataset.title || `${item.dataset.first}'s note`);

  // What the end of the edition says
  const tally = () => {
    const line = page.querySelector("[data-tally]");
    if (!line) return;
    const liked = all('[data-do="like"][aria-pressed="true"]', page).length;
    const people = [...new Set(all(".rd-sent", page).map((sent) => itemOf(sent).dataset.first))];
    const names = people.length > 1 ? `${people.slice(0, -1).join(", ")} and ${people.at(-1)}` : people[0];
    const said = [liked && `liked ${liked} post${liked === 1 ? "" : "s"}`, names && `wrote back to ${names}`].filter(Boolean);
    line.hidden = !said.length;
    line.textContent = said.length ? `You ${said.join(" and ")}.` : "";
  };

  const like = async (item) => {
    const heart = item.querySelector('[data-do="like"]');
    if (!heart || heart.dataset.busy) return;
    const on = heart.getAttribute("aria-pressed") !== "true";
    const set = (value) => {
      heart.setAttribute("aria-pressed", value);
      tally();
    };
    heart.dataset.busy = "1";
    set(on);
    if (!(await actOn(item, "like", { on: on ? "1" : "0" }, () => set(!on)))) set(!on);
    delete heart.dataset.busy;
  };

  const countKept = (by) => {
    const link = page.querySelector("[data-kept-link]");
    if (!link) return;
    const count = link.querySelector("span");
    count.textContent = Number(count.textContent) + by;
    link.hidden = count.textContent === "0";
  };
  const keep = async (item) => {
    if ("kept" in item.dataset) return pushToast({ text: "Already kept." });
    const set = (on) => {
      item.toggleAttribute("data-kept", on);
      const row = item.querySelector('button[data-do="keep"]');
      if (row) row.textContent = on ? "Kept" : "Keep";
      countKept(on ? 1 : -1);
    };
    if (await actOn(item, "keep", { on: "1" }, () => set(false))) set(true);
  };

  const open = (item, on, focus = true) => {
    const opened = item.querySelector("[data-opened]");
    if (!opened) return;
    opened.hidden = !on;
    item.querySelector("[data-closed]").hidden = on;
    const label = item.querySelector(".rd-open");
    label.textContent = on ? "Fold it up" : label.dataset.closedLabel;
    label.setAttribute("aria-expanded", on);
    if (on && focus) opened.querySelector("h3").focus({ preventScroll: true });
    if (!on) item.scrollIntoView({ block: "nearest" });
  };

  // Replying. What was typed stays on this device until it is sent.
  const draftKey = (item) => `reader-reply-${item.dataset.id}`;
  const drafts = {
    get: (item) => localStorage.getItem(draftKey(item)) || "",
    set: (item, text) => (text.trim() ? localStorage.setItem(draftKey(item), text) : localStorage.removeItem(draftKey(item))),
  };
  const sent = (item, text, waits) => {
    const block = make("div", "rd-sent");
    block.append(make("p", "wb-mono", waits ? "Your reply, waiting to go out" : "You replied"), make("p", "", text));
    item.querySelector("[data-reply]").replaceChildren(block);
  };
  const reply = (item, quote = "") => {
    const box = item.querySelector("[data-reply]");
    if (!box) return;
    let field = box.querySelector("textarea");
    if (field && !quote) return box.replaceChildren();
    if (!field) {
      const { first, url } = item.dataset;
      const form = make("form", "rd-reply");
      field = make("textarea");
      field.setAttribute("aria-label", `Your reply to ${first}`);
      field.placeholder = `Write back to ${first}…`;
      field.value = drafts.get(item);
      field.addEventListener("input", () => drafts.set(item, field.value));
      const bar = make("div", "wb-bar");
      const full = make("a", "wb-link", "Full editor");
      full.addEventListener("click", () => (full.href = `${page.dataset.write}?${new URLSearchParams({ kind: "reply", about: url, text: field.value })}`));
      full.href = "#";
      const submit = make("button", "wb-btn wb-hot wb-sm", "Reply");
      bar.append(make("span", "wb-mono", "tells" in page.dataset ? `Goes on your site, and ${first} is told if their site listens` : `Goes on your site. ${first} isn't told while webmentions are off`), full, submit);
      form.append(field, bar);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const text = field.value.trim();
        if (!text) return field.focus();
        submit.disabled = true;
        const answer = await actOn(item, "reply", { content: text }, () => {
          drafts.set(item, text);
          box.replaceChildren();
          reply(item);
          tally();
        });
        submit.disabled = false;
        if (!answer) return;
        drafts.set(item, "");
        sent(item, text, answer.waits);
        tally();
      });
      field.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) form.requestSubmit();
        if (event.key === "Escape") box.replaceChildren();
      });
      box.replaceChildren(form);
    }
    if (quote) {
      field.value = `${field.value.trim() ? `${field.value.trimEnd()}\n\n` : ""}> ${quote}\n\n`;
      drafts.set(item, field.value);
    }
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  };

  // The ⋯ menu
  const menu = make("div", "rd-menu");
  menu.popover = "auto";
  document.body.append(menu);
  let opener = null;
  menu.addEventListener("toggle", (event) => event.newState === "closed" && opener?.setAttribute("aria-expanded", "false"));
  const showMenu = (from) => {
    const item = itemOf(from);
    const { url, title, first, host, site } = item.dataset;
    const pick = (label, run, note) => {
      const choice = button(label, () => {
        menu.hidePopover();
        run();
      });
      if (note) choice.append(make("small", "", note));
      return choice;
    };
    const link = (label, href, outside) => {
      const anchor = make("a", "", label);
      anchor.href = href;
      if (outside) Object.assign(anchor, { target: "_blank", rel: "noopener noreferrer" });
      anchor.addEventListener("click", () => menu.hidePopover());
      return anchor;
    };
    const post = (kind, name, note) => {
      const flag = `${kind}ed`;
      const on = !(flag in item.dataset);
      const set = (value) => item.toggleAttribute(`data-${flag}`, value);
      return pick(on ? name : `Take back the ${kind}`, async () => (await actOn(item, kind, { on: on ? "1" : "0" }, () => set(!on))) && set(on), on && note);
    };
    menu.replaceChildren(
      pick("Keep for later", () => keep(item), "Only you see it"),
      post("repost", "Repost", "Public, on your site"),
      post("bookmark", "Bookmark", "Public, on your site"),
      link("Write a post about it", `${page.dataset.write}?${new URLSearchParams({ kind: "article", text: `[${(title || url).replace(/[[\]]/g, "")}](${url})\n\n` })}`),
      make("hr"),
      pick(`See less of ${first}`, () => act(`/admin/reader/sites/${site}/`, { less: "1" }, () => {})),
      link(`Open on ${host} ↗`, url, true),
    );
    opener = from;
    from.setAttribute("aria-expanded", "true");
    menu.showPopover();
    const at = from.getBoundingClientRect();
    const height = menu.offsetHeight;
    menu.style.left = `${Math.max(10, Math.min(at.left, innerWidth - 262))}px`;
    menu.style.top = `${at.bottom + height + 80 > innerHeight ? Math.max(10, at.top - height - 6) : at.bottom + 6}px`;
    menu.querySelector("button").focus();
  };
  menu.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const rows = all("button, a", menu);
    rows[(rows.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length].focus();
  });

  page.addEventListener("click", (event) => {
    const from = event.target.closest("[data-do]");
    if (!from) return;
    const item = itemOf(from);
    const run = {
      like: () => like(item),
      reply: () => reply(item),
      menu: () => showMenu(from),
      keep: () => keep(item),
      open: () => open(item, item.querySelector("[data-opened]").hidden),
      rest: () => {
        item.querySelector(".rd-cut").classList.remove("rd-cut");
        from.remove();
      },
      more: () => {
        const folded = all(".rd-note[hidden]", from.parentElement);
        folded.forEach((note) => (note.hidden = false));
        from.remove();
      },
    }[from.dataset.do];
    run?.();
  });

  // Select some of a post to answer that part
  const quoteButton = button("Quote in a reply", () => {}, "wb-btn wb-sm rd-quote");
  document.addEventListener("selectionchange", () => getSelection().isCollapsed && quoteButton.remove());
  document.addEventListener("pointerup", (event) =>
    setTimeout(() => {
      if (event.target === quoteButton) return;
      quoteButton.remove();
      const selection = getSelection();
      const text = selection.toString().trim();
      const body = selection.anchorNode?.parentElement?.closest(".rd-item .rd-body");
      if (!text || text.length > 600 || !body?.contains(selection.focusNode)) return;
      const at = selection.getRangeAt(0).getBoundingClientRect();
      quoteButton.style.left = `${Math.max(90, Math.min(at.left + at.width / 2, innerWidth - 90)) + scrollX}px`;
      quoteButton.style.top = `${at.top + scrollY - 8}px`;
      quoteButton.onclick = () => {
        quoteButton.remove();
        selection.removeAllRanges();
        reply(itemOf(body), text.replace(/\s*\n+\s*/g, "\n> "));
      };
      document.body.append(quoteButton);
    }),
  );

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest("input, textarea, select, dialog, [popover]")) return;
    const items = all(".rd-item", page).filter((item) => item.offsetParent);
    const here = items.findIndex((item) => item.classList.contains("rd-on"));
    const current = items[here];
    const go = (item) => {
      if (!item) return;
      current?.classList.remove("rd-on");
      item.classList.add("rd-on");
      item.scrollIntoView({ block: "start" });
    };
    if (event.key === "j") return go(items[here + 1]);
    if (event.key === "k") return go(items[here - 1]);
    if (!current) return;
    if (event.key === "l") like(current);
    else if (event.key === "s") keep(current);
    else if (event.key === "o") {
      if (current.querySelector("[data-opened]")) open(current, current.querySelector("[data-opened]").hidden, false);
      else window.open(current.dataset.url, "_blank", "noopener,noreferrer");
    } else if (event.key === "r") {
      event.preventDefault();
      reply(current);
    }
  });

  // Where you are, beside the page
  const links = all(".rd-rail a", page);
  if (links.length) {
    const eye = new IntersectionObserver(
      (seen) =>
        seen.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((link) => (link.hash === `#${entry.target.id}` ? link.setAttribute("aria-current", "true") : link.removeAttribute("aria-current")));
        }),
      { rootMargin: "-15% 0px -75% 0px" },
    );
    links.forEach((link) => eye.observe(document.getElementById(link.hash.slice(1))));
  }

  // The first time: how many are ticked
  const first = page.querySelector("[data-first-time]");
  first?.addEventListener("change", () => (first.querySelector("[data-ticked]").textContent = all("input:checked", first).length));
  // A list from another reader is sent once it is chosen
  page.querySelector("[data-import] input[type=file]")?.addEventListener("change", (event) => event.target.files.length && event.target.form.submit());
  // Posts are still coming in. Don't take the page away from someone who began to read.
  if ("coming" in page.dataset) {
    setTimeout(() => {
      const busy = document.activeElement?.closest("input, textarea, select, details") || page.querySelector("[data-opened]:not([hidden]), .rd-reply, details[open]");
      if (scrollY < 200 && !busy) location.reload();
    }, 4000);
  }
  tally();

  // What still waits to go out shows as done
  outbox.all().then((items) => {
    items.forEach(({ url, on, said }) => {
      const [, id, kind] = url.match(/\/posts\/(\d+)\/(\w+)\/$/) || [];
      const item = id && page.querySelector(`[data-id="${id}"]`);
      if (!item) return;
      if (kind === "reply") {
        if (item.querySelector("[data-reply]")) sent(item, said, true);
      } else if (kind === "like") item.querySelector('[data-do="like"]')?.setAttribute("aria-pressed", on !== "0");
      else item.toggleAttribute(kind === "keep" ? "data-kept" : `data-${kind}ed`, on !== "0");
    });
    tally();
  }, () => {});
})();
