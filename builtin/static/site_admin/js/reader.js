// The reader's islands (packages/desk/reader) do what can be done with a post. This is what they can't see from there: pictures that
// didn't come, posts that open, and words that someone selected.
(() => {
  const page = document.querySelector("[data-reader]");
  if (!page) return;

  // A picture that can't be had: a face becomes a letter, and others go away
  const lost = (image) => {
    if (image.dataset.initial) image.replaceWith(Object.assign(document.createElement("span"), { className: image.className, textContent: image.dataset.initial }));
    else if (image.matches(".rd-thumb")) {
      image.closest(".rd-closed").classList.add("rd-bare");
      image.closest(".rd-item").classList.remove("rd-wide");
      image.remove();
    } else if (image.closest(".rd-body")) image.hidden = true;
  };
  document.addEventListener("error", (event) => event.target.matches?.("img") && lost(event.target), true);
  page.querySelectorAll("img").forEach((image) => image.complete && image.currentSrc && !image.naturalWidth && lost(image));

  /** Tells the island of a post something. */
  const tell = (item, what) => {
    const told = item.querySelector("[id^=told-]");
    told.value = what;
    told.dispatchEvent(new Event("change", { bubbles: true }));
  };
  document.addEventListener("toggle", (event) => event.target.matches(".rd-long > details") && tell(event.target.parentElement, event.target.open ? "opened" : "folded"), true);
  // <open-away href> opens a tab: O, on what isn't here in full
  customElements.define("open-away", class extends HTMLElement {
    connectedCallback() {
      window.open(this.getAttribute("href"), "_blank", "noopener,noreferrer");
    }
  });
  // Select some of a post to answer that part
  const quote = Object.assign(document.createElement("button"), { type: "button", className: "wb-btn wb-sm rd-quote", textContent: "Quote in a reply" });
  document.addEventListener("selectionchange", () => getSelection().isCollapsed && quote.remove());
  document.addEventListener("pointerup", (event) =>
    setTimeout(() => {
      if (event.target === quote) return;
      quote.remove();
      const selection = getSelection();
      const text = selection.toString().trim();
      const body = selection.anchorNode?.parentElement?.closest(".rd-item .rd-body");
      if (!text || text.length > 600 || !body?.contains(selection.focusNode)) return;
      const at = selection.getRangeAt(0).getBoundingClientRect();
      quote.style.left = `${Math.max(90, Math.min(at.left + at.width / 2, innerWidth - 90)) + scrollX}px`;
      quote.style.top = `${at.top + scrollY - 8}px`;
      quote.onclick = () => {
        quote.remove();
        selection.removeAllRanges();
        tell(body.closest(".rd-item"), `quote ${text.replace(/\s*\n+\s*/g, "\n")}`);
      };
      document.body.append(quote);
    }),
  );

  // The first time: how many are ticked
  const first = page.querySelector("[data-first-time]");
  first?.addEventListener("change", () => (first.querySelector("[data-ticked]").textContent = first.querySelectorAll("input:checked").length));
  // A list from another reader is sent once it is chosen
  page.querySelector("[data-import] input[type=file]")?.addEventListener("change", (event) => event.target.files.length && event.target.form.submit());
})();
