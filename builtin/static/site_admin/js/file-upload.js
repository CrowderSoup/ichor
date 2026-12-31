// <file-upload for="photo"> sends files straight from this device to the site's storage (docs/design/uploads.md). It takes them from the file
// input that is in it, and whatever is dropped on it, or anywhere with `page`. For each it says {key, name}, and once it is there {key, name,
// file, url}, or with `incoming` or `cleaning` instead of `file`, or {key, name, error}. Always in the order that they were chosen.
//
// In a form without an island it gets `field`: then it shows the files itself, and has the form send their ids by that name. A form isn't sent
// before its files have arrived, and with `sends` it goes by itself then. `words` names a field for a description of each.
(() => {
  // How often to try when the connection fails, as it does on a phone.
  const TRIES = 3;
  const again = async (ask) => {
    for (let n = 1; ; n++) {
      try {
        return await ask();
      } catch (error) {
        if (n === TRIES) throw error;
        await new Promise((resolve) => setTimeout(resolve, n * 1000));
      }
    }
  };
  const inTurns = (most) => {
    let now = 0;
    const waiting = [];
    const next = () => {
      while (now < most && waiting.length) {
        now++;
        waiting.shift()();
      }
    };
    return async (work) => {
      await new Promise((resolve) => {
        waiting.push(resolve);
        next();
      });
      try {
        return await work();
      } finally {
        now--;
        next();
      }
    };
  };
  const sending = inTurns(3);
  // The site holds a whole picture while it looks at it.
  const completing = inTurns(1);

  const askSite = async (step, fields) => {
    const request = { method: "POST", body: new URLSearchParams(fields), headers: { Accept: "application/json" } };
    const response = await again(() => fetch(`/admin/files/${step}/`, request)).catch(() => {
      throw new Error("Your site can't be reached.");
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(answer.error || answer.text || "The upload didn't work. Reload the page and try again.");
    return answer;
  };
  // Not with fetch, which can't say how far it is.
  const put = (file, { url, type }, progress) =>
    new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("PUT", url);
      request.setRequestHeader("Content-Type", type);
      request.upload.addEventListener("progress", (event) => event.lengthComputable && progress(event.loaded / event.total));
      request.addEventListener("load", () => resolve(request.status));
      request.addEventListener("error", reject);
      request.send(file);
    });

  let busy = 0;
  addEventListener("beforeunload", (event) => busy && event.preventDefault());
  const send = async (file, purpose, progress = () => {}) => {
    busy++;
    try {
      const id = await sending(async () => {
        const place = await askSite("send", { for: purpose, name: file.name, size: file.size });
        const status = await again(() => put(file, place, progress)).catch(() => 0);
        if (status !== 200) throw new Error(`${file.name} didn't arrive. Check your connection and try again.`);
        return place.id;
      });
      return await completing(() => askSite("complete", { id }));
    } finally {
      busy--;
    }
  };

  const make = (tag, properties, ...inside) => {
    const element = Object.assign(document.createElement(tag), properties);
    element.append(...inside);
    return element;
  };
  const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes("Files");

  customElements.define(
    "file-upload",
    class extends HTMLElement {
      // For whoever shows a file in a way of its own, as the text of a post does.
      static send = send;
      coming = 0;
      count = 0;
      told = Promise.resolve();

      connectedCallback() {
        this.stop = new AbortController();
        const { signal } = this.stop;
        // What the input says means nothing to others.
        const chosen = (event) => {
          if (event.target.type !== "file") return;
          event.stopPropagation();
          this.add(event.target.files);
          event.target.value = "";
        };
        this.addEventListener("change", chosen, { signal, capture: true });
        const place = this.hasAttribute("page") ? document : this;
        const light = (on) => (this.querySelector(".wb-drop") || this).classList.toggle("wb-over", on);
        const over = (event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          light(true);
        };
        place.addEventListener("dragenter", over, { signal });
        place.addEventListener("dragover", over, { signal });
        place.addEventListener("dragleave", (event) => place.contains(event.relatedTarget) || light(false), { signal });
        const dropped = (event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          light(false);
          this.add(event.dataTransfer.files);
        };
        place.addEventListener("drop", dropped, { signal });
        if (!this.hasAttribute("field")) return;
        // This listens before everything else that sends forms.
        const hold = (event) => {
          if (event.target !== this.form || !this.coming) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          this.held = { by: event.submitter };
        };
        addEventListener("submit", hold, { signal, capture: true });
        this.form.addEventListener("reset", () => this.list?.replaceChildren(), { signal });
      }
      disconnectedCallback() {
        this.stop.abort();
      }

      get form() {
        return this.hasAttribute("form") ? document.getElementById(this.getAttribute("form")) : this.closest("form");
      }
      add(files) {
        const isOne = !this.querySelector("input[type=file]").multiple;
        for (const file of [...files].slice(0, isOne ? 1 : files.length)) {
          const about = { key: ++this.count, name: file.name };
          const row = this.hasAttribute("field") && this.draw(file, isOne);
          this.coming++;
          this.tell(about);
          const sent = send(file, this.getAttribute("for"), (part) => row && row.goes(part)).catch((error) => ({ error: error.message }));
          this.told = this.told.then(async () => {
            const answer = await sent;
            this.coming--;
            if (row) row.ends(answer);
            this.tell({ ...about, ...answer });
            this.settle();
          });
        }
      }
      tell(what) {
        this.value = JSON.stringify(what);
        this.dispatchEvent(new Event("change", { bubbles: true }));
      }

      /** A file in the list of a form. */
      draw(file, isOne) {
        if (!this.list) this.append((this.list = make("ul", { className: "wb-files" })));
        const says = make("span", { className: "wb-mono", role: "status" }, "Waiting…");
        const remove = make("button", { type: "button", className: "wb-link" }, "Remove");
        const item = make("li", {}, make("b", {}, file.name), says, remove);
        remove.setAttribute("aria-label", `Remove ${file.name}`);
        remove.addEventListener("click", () => {
          item.remove();
          this.settle();
        });
        if (file.type.startsWith("image/")) {
          const image = make("img", { src: URL.createObjectURL(file), alt: "" });
          image.addEventListener("load", () => URL.revokeObjectURL(image.src));
          item.prepend(image);
        }
        if (this.hasAttribute("words")) {
          const words = make("input", { name: this.getAttribute("words"), placeholder: "Describe it for people who can't see it" });
          words.setAttribute("aria-label", `Description of ${file.name}`);
          item.querySelector("b").replaceWith(words);
        }
        if (isOne) this.list.replaceChildren();
        this.list.append(item);
        return {
          goes: (part) => (says.textContent = part < 1 ? `${Math.floor(part * 100)}%` : "Checking…"),
          ends: (answer) => {
            says.textContent = answer.error || (answer.cleaning ? "Being prepared" : "");
            item.toggleAttribute("data-failed", Boolean(answer.error));
            if (answer.error) return;
            const id = make("input", { type: "hidden", name: this.getAttribute("field"), value: answer.file || answer.incoming || answer.cleaning });
            if (this.hasAttribute("form")) id.setAttribute("form", this.getAttribute("form"));
            item.append(id);
            id.dispatchEvent(new Event("change", { bubbles: true }));
          },
        };
      }
      /** Sends a form that waited, unless a file of it failed: whoever chose that has to see it first. */
      settle() {
        if (this.coming || !this.list) return;
        const { held } = this;
        this.held = null;
        if (this.list.querySelector("[data-failed]")) return;
        if (held || (this.hasAttribute("sends") && this.list.querySelector("[type=hidden]"))) this.form.requestSubmit(held?.by);
      }
    },
  );
})();
