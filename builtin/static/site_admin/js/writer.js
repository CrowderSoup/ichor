// What the writer's island (packages/desk/writer) can't do itself, as elements that it draws. It tells them things by their attributes, and
// they answer with a `change` event and their value. The text itself is written in text.js, which is made from editor/.
(() => {
  const toast = (entry) => window.siteAdminToasts.push([entry]);
  class Teller extends HTMLElement {
    tell(value) {
      this.value = value;
      this.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  // --- The text ---
  // <writer-text awake hint="Say something." add="2 - a line" files-apart> puts the editor on its textarea once it is awake. `add` is a
  // number that is another one each time, and lines for the end of the text. It says "waiting" while pictures in the text are on their way,
  // "failed" when one didn't arrive, and "" when all is well.

  // A request that can say how far it is
  const sendPicture = (file, progress) =>
    new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      const data = new FormData();
      data.set("photo", file);
      request.open("POST", document.querySelector("photo-files").getAttribute("to"));
      request.responseType = "json";
      request.upload.addEventListener("progress", (event) => event.lengthComputable && progress(event.loaded / event.total));
      request.addEventListener("load", () => (request.status === 200 && request.response?.url ? resolve(request.response) : reject(new Error(request.response?.error || "The upload didn't work."))));
      request.addEventListener("error", () => reject(new Error("Your site can't be reached.")));
      request.send(data);
    });
  // What the palette finds, by the address that visitors see
  const PUBLIC = [["/admin/posts/", "/blog/post/"], ["/admin/pages/", "/page/"], ["/admin/projects/", "/projects/"]];
  const findOwn = async (words) => {
    const { results } = await (await fetch(`/admin/find/?q=${encodeURIComponent(words)}`)).json();
    return results.map((item) => {
      const [from, to] = PUBLIC.find(([start]) => item.url.startsWith(start));
      return { ...item, url: item.url.replace(from, to) };
    });
  };
  customElements.define(
    "writer-text",
    class extends Teller {
      static observedAttributes = ["awake", "hint", "add"];
      attributeChangedCallback(name, _, value) {
        if (name === "awake") this.start();
        else if (name === "hint") this.text?.hint(value);
        else if (value && this.text) this.text.append(value.split("\n").slice(1));
      }
      // It can be woken before it is on the page, when the island draws all of itself again.
      connectedCallback() {
        if (this.hasAttribute("awake")) this.start();
      }
      start() {
        // If the editor didn't load, there is the box, and the words in it.
        if (this.text || !this.isConnected || !window.ichorText) return;
        this.text = window.ichorText.mount(this.querySelector("textarea"), {
          tools: document.querySelector("[data-tools]"),
          upload: sendPicture,
          find: findOwn,
          toast,
          takesFiles: (files) => this.hasAttribute("files-apart") && (document.querySelector("photo-files").add(files), true),
          pictures: (how) => this.tell(how),
        });
        this.text.hint(this.getAttribute("hint"));
      }
      focus() {
        (this.text || this.querySelector("textarea")).focus();
      }
    },
  );

  // The title is as tall as its text, also in browsers that can't do that by themselves.
  if (!CSS.supports("field-sizing", "content")) {
    const fit = () => {
      const box = document.getElementById("id_title");
      box.style.height = "auto";
      box.style.height = `${box.scrollHeight}px`;
    };
    document.addEventListener("input", (event) => event.target.id === "id_title" && fit());
    addEventListener("load", fit);
  }

  // --- Files ---
  // <photo-files to="/address/"> sends the pictures that someone chose or dropped, one by one. For each it says {coming, id, url} or
  // {coming, error}, where `coming` is how many are still on their way.
  customElements.define(
    "photo-files",
    class extends Teller {
      constructor() {
        super();
        this.coming = 0;
        this.queue = Promise.resolve();
        this.addEventListener(
          "change",
          (event) => {
            if (event.target === this) return;
            event.stopPropagation(); // only files, which mean nothing to the island
            this.add(event.target.files);
            event.target.value = "";
          },
          true,
        );
        const over = (on) => this.firstElementChild.classList.toggle("wb-over", on);
        this.addEventListener("dragover", (event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          over(true);
        });
        this.addEventListener("dragleave", () => over(false));
        this.addEventListener("drop", (event) => {
          over(false);
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          this.add(event.dataTransfer.files);
        });
      }
      add(files) {
        const pictures = [...files].filter((file) => file.type.startsWith("image/"));
        if (!pictures.length) return;
        this.coming += pictures.length;
        this.say({});
        for (const file of pictures) {
          this.queue = this.queue.then(async () => {
            const said = await this.send(file).catch((error) => ({ error: `${file.name}: ${error.message}` }));
            this.coming -= 1;
            this.say(said);
          });
        }
      }
      async send(file) {
        const data = new FormData();
        data.set("photo", file);
        const response = await fetch(this.getAttribute("to"), { method: "POST", body: data });
        const answer = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(answer.error || "The upload didn't work. Try again.");
        return { id: answer.id, url: answer.url };
      }
      say(what) {
        this.tell(JSON.stringify({ coming: this.coming, ...what }));
      }
    },
  );

  // <track-file> says the name of the file in it, and after a line break what is in that.
  customElements.define(
    "track-file",
    class extends Teller {
      constructor() {
        super();
        this.addEventListener(
          "change",
          async (event) => {
            if (event.target === this) return;
            event.stopPropagation();
            const [file] = event.target.files;
            this.tell(file ? `${file.name}\n${await file.text()}` : "");
          },
          true,
        );
      }
    },
  );

  // --- Where a check-in is ---
  // <place-map awake at="45.5 -122.6" locate="1"> says "latitude longitude" when someone clicks it. When `locate` is another number, it
  // asks the browser where they are.
  const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/leaflet";
  let leaflet;
  const loadLeaflet = () =>
    (leaflet ??= new Promise((onload, onerror) => {
      const add = (tag, properties) => document.head.append(Object.assign(document.createElement(tag), { crossOrigin: "anonymous", ...properties }));
      add("link", { rel: "stylesheet", href: `${LEAFLET}.css`, integrity: "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H" });
      add("script", { src: `${LEAFLET}.js`, integrity: "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH", onload, onerror });
    }));
  customElements.define(
    "place-map",
    class extends Teller {
      static observedAttributes = ["awake", "at", "locate"];
      attributeChangedCallback(name, _, value) {
        if (name === "awake" && value !== null) this.start();
        else if (name === "at") this.show();
        else if (name === "locate" && value) this.locate();
      }
      async start() {
        await loadLeaflet().catch(() => {});
        if (!window.L) return;
        if (this.map) return this.map.invalidateSize();
        this.map = window.L.map(this).setView([40, -100], 3);
        window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap contributors", maxZoom: 19 }).addTo(this.map);
        this.map.on("click", ({ latlng }) => this.say(latlng.lat, latlng.lng));
        this.show();
      }
      show() {
        const at = (this.getAttribute("at") || "").split(" ").map(parseFloat);
        if (!this.map || at.length !== 2 || at.some(Number.isNaN)) return;
        this.marker = this.marker ? this.marker.setLatLng(at) : window.L.marker(at).addTo(this.map);
        this.map.setView(at, Math.max(this.map.getZoom(), 14));
      }
      locate() {
        const failed = () => toast({ level: "error", text: "Your browser didn't share your location." });
        if (!navigator.geolocation) return failed();
        navigator.geolocation.getCurrentPosition(({ coords }) => this.say(coords.latitude, coords.longitude), failed, { enableHighAccuracy: true, timeout: 10000 });
      }
      say(latitude, longitude) {
        this.tell(`${latitude.toFixed(6)} ${longitude.toFixed(6)}`);
      }
    },
  );

  // --- The page ---
  // <later-tab to="1 https://…"> opens a tab when it is clicked, unless it has `nothing`, or it would count as a pop-up. The tab goes to `to`
  // once that is another one, or closes when that has no address.
  customElements.define(
    "later-tab",
    class extends HTMLElement {
      static observedAttributes = ["to"];
      constructor() {
        super();
        this.addEventListener("click", () => this.hasAttribute("nothing") || this.tab || (this.tab = window.open("", "_blank")), true);
      }
      attributeChangedCallback(_name, _before, value) {
        const address = (value || "").split(" ")[1];
        if (address) this.tab && (this.tab.location = address);
        else this.tab?.close();
        this.tab = null;
      }
    },
  );

  // While <leave-guard> is there, the browser asks before it leaves the page. Sending another form, such as the one for the trash, means
  // leaving whatever isn't saved.
  customElements.define(
    "leave-guard",
    class extends HTMLElement {
      connectedCallback() {
        this.stop = new AbortController();
        const { signal } = this.stop;
        addEventListener("beforeunload", (event) => event.preventDefault(), { signal });
        addEventListener("submit", (event) => event.defaultPrevented || this.stop.abort(), { signal });
      }
      disconnectedCallback() {
        this.stop.abort();
      }
    },
  );
})();
