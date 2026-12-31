// A real Chrome for a check to use: its keyboard, its mouse, and what is on the screen.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const nap = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Without a screen it says that there is no mouse.
const MOUSE = "primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4";
const KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Home: 36, End: 35 };

export async function chrome({ width = 1280, height = 900, mobile = false } = {}) {
	const profile = mkdtempSync(join(tmpdir(), "ichor-chrome-"));
	const child = spawn(process.env.CHROME || "google-chrome-stable", ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", `--blink-settings=${MOUSE}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
	const port = await new Promise((resolve, reject) => {
		let said = "";
		child.on("error", reject);
		child.on("exit", () => reject(new Error(`Chrome stopped: ${said}`)));
		child.stderr.on("data", (data) => {
			said += data;
			const found = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(said);
			if (found) resolve(found[1]);
		});
	});
	let target;
	while (!target) target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((one) => one.type === "page") ?? (await nap(100));
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((resolve) => (socket.onopen = resolve));
	let last = 0;
	const answers = {};
	/** What went wrong in the page's scripts */
	const problems = [];
	/** What the page asked before going on, and what to answer. */
	const asked = { all: [], yes: true };
	const send = (method, params = {}) => new Promise((resolve) => ((answers[++last] = resolve), socket.send(JSON.stringify({ id: last, method, params }))));
	socket.onmessage = ({ data }) => {
		const said = JSON.parse(data);
		if (said.method === "Runtime.exceptionThrown") problems.push(said.params.exceptionDetails.exception?.description?.slice(0, 600));
		// A warning is blood-web's, when an island isn't what the server drew.
		if (said.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(said.params.type)) problems.push(said.params.args.map((arg) => arg.description || arg.value).join(" ").slice(0, 600));
		if (said.method === "Page.javascriptDialogOpening") (asked.all.push(said.params.message), send("Page.handleJavaScriptDialog", { accept: asked.yes }));
		answers[said.id]?.(said.result ?? said.error);
	};
	for (const domain of ["Page", "Runtime", "DOM"]) await send(`${domain}.enable`);
	await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
	if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true });

	const run = async (code) => {
		const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
		if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
		return result?.value;
	};
	const until = async (code, ms = 8000) => {
		let value;
		for (const end = Date.now() + ms; Date.now() < end; await nap(60)) if ((value = await run(code).catch(() => false))) return value;
		return value;
	};
	const go = async (url) => {
		// The page before this one is complete too, so it gets a mark that the new one doesn't have.
		await run("window.isBefore = true");
		await send("Page.navigate", { url });
		await until("return !window.isBefore && document.readyState === 'complete'", 30000);
		await nap(150);
	};
	/** Presses a key, such as "Enter" or "Ctrl+Shift+z". */
	const press = async (name, times = 1) => {
		const parts = name.split("+");
		const key = parts.pop() || "+";
		const modifiers = (parts.includes("Alt") ? 1 : 0) + (parts.includes("Ctrl") ? 2 : 0) + (parts.includes("Shift") ? 8 : 0);
		const code = KEYS[key] ? key : /\d/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`;
		const windowsVirtualKeyCode = KEYS[key] ?? key.toUpperCase().charCodeAt(0);
		const text = key === "Enter" ? "\r" : key.length === 1 && !(modifiers & 3) ? key : undefined;
		for (let i = 0; i < times; i++) {
			await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code, windowsVirtualKeyCode, modifiers, text });
			await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode, modifiers });
		}
		await nap(30);
	};
	const type = async (text) => {
		for (const letter of text) {
			if (letter === "\n") await press("Enter");
			else await send("Input.dispatchKeyEvent", { type: "keyDown", key: letter, text: letter }).then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key: letter }));
		}
		await nap(30);
	};
	const mouse = (type, x, y, more = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
	/** Where something is: the middle of what `find` (a selector, or code that returns an element) finds */
	const place = async (find) => {
		const box = await run(`const one = ${/^[\w.#[]/.test(find) && !find.includes("(") ? `document.querySelector(${JSON.stringify(find)})` : find}; one.scrollIntoView({ block: "nearest" }); const b = one.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]`);
		return { x: box[0] + box[2] / 2, y: box[1] + box[3] / 2, left: box[0], top: box[1], width: box[2], height: box[3] };
	};
	const click = async (find, dx = 0, dy = 0) => {
		const { x, y } = typeof find === "string" ? await place(find) : find;
		await mouse("mouseMoved", x + dx, y + dy, { buttons: 0 });
		await mouse("mousePressed", x + dx, y + dy);
		await mouse("mouseReleased", x + dx, y + dy);
		await nap(60);
	};
	const shot = async (name) => process.env.SHOTS && writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
	const stop = async () => {
		child.removeAllListeners("exit");
		const gone = new Promise((resolve) => child.on("exit", resolve));
		child.kill();
		await gone;
		rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
	};
	return { send, run, until, go, press, type, mouse, place, click, shot, stop, problems, asked };
}
