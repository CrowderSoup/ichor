// `cf`'s side in JavaScript: runs a module with blood-web's Worker, and gives it D1, R2, variables and fetch.
// Adapted from Artery (https://github.com/matthewp/artery), MIT: see LICENSE-Artery.
import { createWorker } from "./blood-worker.js";

const enc = new TextEncoder();
const dec = new TextDecoder();

// A growing little-endian byte writer for what imports hand back to the module: one buffer
// instead of a small array per field.
class Out {
  constructor(n = 256) { this.b = new Uint8Array(n); this.v = new DataView(this.b.buffer); this.n = 0; }
  room(k) {
    if (this.n + k <= this.b.length) return;
    const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k));
    b.set(this.b.subarray(0, this.n));
    this.b = b;
    this.v = new DataView(b.buffer);
  }
  u8(x) { this.room(1); this.b[this.n++] = x; return this; }
  u32(x) { this.room(4); this.v.setUint32(this.n, x, true); this.n += 4; return this; }
  i64(x) { this.room(8); this.v.setBigInt64(this.n, BigInt(x), true); this.n += 8; return this; }
  u64(x) { this.room(8); this.v.setBigUint64(this.n, BigInt(x), true); this.n += 8; return this; }
  f64(x) { this.room(8); this.v.setFloat64(this.n, x, true); this.n += 8; return this; }
  // Length-prefixed bytes or text.
  bytes(x) { this.u32(x.length); this.room(x.length); this.b.set(x, this.n); this.n += x.length; return this; }
  str(s) {
    this.room(4 + 3 * s.length);
    const w = s.length ? enc.encodeInto(s, this.b.subarray(this.n + 4)).written : 0;
    this.v.setUint32(this.n, w, true);
    this.n += 4 + w;
    return this;
  }
  done() { return this.b.subarray(0, this.n); }
}

// D1 values (packages/cf/d1.blood): tag byte, then 1 i64 / 2 f64 / 3 text / 4 blob payloads.
function decodeValues(b, from = { at: 0 }) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let { at } = from;
  const n = v.getUint32(at, true); at += 4;
  const out = [];
  for (let i = 0; i < n; i++) {
    const tag = b[at++];
    if (tag === 0) out.push(null);
    else if (tag === 1) { out.push(Number(v.getBigInt64(at, true))); at += 8; }
    else if (tag === 2) { out.push(v.getFloat64(at, true)); at += 8; }
    else {
      const len = v.getUint32(at, true); at += 4;
      const bytes = b.slice(at, at + len); at += len;
      out.push(tag === 3 ? dec.decode(bytes) : bytes);
    }
  }
  from.at = at;
  return out;
}

function decodeStatements(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const from = { at: 4 };
  return Array.from({ length: v.getUint32(0, true) }, () => {
    const start = from.at + 4, end = start + v.getUint32(from.at, true);
    from.at = end;
    return [dec.decode(b.slice(start, end)), decodeValues(b, from)];
  });
}

function encodeValue(o, x) {
  if (x === null || x === undefined) o.u8(0);
  else if (typeof x === "bigint" || (typeof x === "number" && Number.isInteger(x))) o.u8(1).i64(x);
  else if (typeof x === "number") o.u8(2).f64(x);
  else if (typeof x === "string") o.u8(3).str(x);
  else o.u8(4).bytes(x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(x.buffer ?? x, x.byteOffset ?? 0, x.byteLength ?? x.length));
}

function encodeRows(columns, rows) {
  const o = new Out();
  o.u32(columns.length);
  for (const c of columns) o.str(c);
  o.u32(rows.length);
  for (const r of rows) for (const x of r) encodeValue(o, x);
  return o.done();
}

const encodeRun = (changes, last) => new Out(16).u64(changes).i64(last).done();

// R2 object info (packages/cf/r2.blood): key, etag, content type, size (u64), uploaded (u64 ms).
function encodeInfo(o, x) {
  return o.str(x.key).str(x.etag ?? "").str(x.httpMetadata?.contentType ?? "application/octet-stream").u64(x.size ?? 0).u64(x.uploaded ? x.uploaded.getTime() : 0);
}

// R2 serve (cf.serve): the module answered with a marker instead of a body; the
// object streams from R2 into the response without passing through the module. R2 handles
// If-None-Match etc. (onlyIf) and Range from the request's own headers.
async function serveR2(request, out, env) {
  const headers = new Headers(out.headers);
  const bucket = headers.get("x-cf-r2-bucket"), key = decodeURIComponent(headers.get("x-cf-r2-key") ?? "");
  headers.delete("x-cf-r2-bucket");
  headers.delete("x-cf-r2-key");
  const b = env?.[bucket];
  if (!b || typeof b.head !== "function") {
    console.error(`cf: no R2 bucket bound as ${bucket}`);
    return new Response("Internal Server Error\n", { status: 500 });
  }
  let obj;
  try {
    obj = await b.get(key, { onlyIf: request.headers, range: request.headers });
  } catch (e) {
    const msg = String(e?.message ?? e);
    if (/range/i.test(msg)) {
      const h = await b.head(key).catch(() => null);
      return new Response(null, { status: 416, headers: h ? { "Content-Range": `bytes */${h.size}` } : {} });
    }
    console.error(`cf: R2 ${bucket} get ${key}: ${msg}`);
    return new Response("Internal Server Error\n", { status: 500 });
  }
  if (!obj) return new Response("Not Found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  obj.writeHttpMetadata(headers);
  headers.set("ETag", obj.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  let status = 200;
  // A range that starts past the end is 416 (Miniflare clamps it instead of refusing).
  const asked = /^\s*bytes=\s*(\d+)\s*-/.exec(request.headers.get("range") ?? "");
  if (asked && Number(asked[1]) >= obj.size) {
    obj.body.cancel?.();
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${obj.size}` } });
  }
  if (obj.range && request.headers.has("range")) {
    const offset = obj.range.offset ?? (obj.range.suffix != null ? Math.max(0, obj.size - obj.range.suffix) : 0);
    const length = obj.range.length ?? (obj.range.suffix != null ? Math.min(obj.range.suffix, obj.size) : obj.size - offset);
    status = 206;
    headers.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set("Content-Length", String(length));
  } else {
    headers.set("Content-Length", String(obj.size));
  }
  if (request.method === "HEAD") { obj.body.cancel?.(); return new Response(null, { status, headers }); }
  return new Response(obj.body, { status, headers });
}

// A request to send (fetch.blood).
function decodeRequest(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 0;
  const bytes = () => { const n = v.getUint32(at, true); at += 4; const s = b.slice(at, at + n); at += n; return s; };
  const str = () => dec.decode(bytes());
  const method = str(), url = str();
  const n = v.getUint32(at, true); at += 4;
  const headers = [];
  for (let i = 0; i < n; i++) headers.push([str(), str()]);
  return { method, url, headers, body: bytes() };
}

/** What a module can call. `slot` is blood-web's: the instance, and the request it is working on. */
function imports(slot) {
	let pending = null;
	const view = (p, n) => new Uint8Array(slot.exports.memory.buffer, p >>> 0, n >>> 0);
	const text = (p, n) => (n >>> 0 ? dec.decode(view(p, n)) : "");
	const hold = (s) => ((pending = typeof s === "string" ? enc.encode(s) : s), pending.length);
	const failed = (e) => (hold(String(e?.message ?? e)), -2);
	// A call that waits, on the binding it names first.
	const on = (method, what, fn) =>
		new WebAssembly.Suspending(async (bp, bn, ...args) => {
			const name = text(bp, bn);
			const binding = slot.env?.[name];
			if (typeof binding?.[method] !== "function") return failed(`no ${what} bound as ${name}`);
			try {
				return await fn(binding, ...args);
			} catch (e) {
				return failed(e);
			}
		});
	return {
		env: {
			cf_pending: () => pending?.length ?? 0,
			cf_take: (p, n) => {
				if (!pending) return 0;
				const part = pending.subarray(0, n >>> 0);
				view(p, n).set(part);
				pending = null;
				return part.length;
			},
			cf_var: (p, n) => {
				const v = slot.env?.[text(p, n)];
				return typeof v === "string" ? hold(v) : -1;
			},
			cf_log: (p, n) => console.error(text(p, n)),
			cf_d1: on("prepare", "D1 database", async (db, sp, sn, pp, pn, rows) => {
				const statement = db.prepare(text(sp, sn)).bind(...decodeValues(view(pp, pn)));
				if (rows) {
					const [columns = [], ...found] = await statement.raw({ columnNames: true });
					return hold(encodeRows(columns, found));
				}
				const { meta } = await statement.run();
				return hold(encodeRun(meta?.changes ?? 0, meta?.last_row_id ?? 0));
			}),
			cf_d1_batch: on("batch", "D1 database", async (db, p, n) => {
				const all = decodeStatements(view(p, n));
				if (all.length) await db.batch(all.map(([sql, values]) => db.prepare(sql).bind(...values)));
				return 0;
			}),
			cf_r2_get: on("head", "R2 bucket", async (bucket, kp, kn) => {
				const o = await bucket.get(text(kp, kn));
				return o ? hold(encodeInfo(new Out(), o).bytes(new Uint8Array(await o.arrayBuffer())).done()) : -1;
			}),
			cf_r2_head: on("head", "R2 bucket", async (bucket, kp, kn) => {
				const o = await bucket.head(text(kp, kn));
				return o ? hold(encodeInfo(new Out(), o).done()) : -1;
			}),
			cf_r2_put: on("head", "R2 bucket", async (bucket, kp, kn, vp, vn, cp, cn) => {
				const o = await bucket.put(text(kp, kn), view(vp, vn).slice(), { httpMetadata: { contentType: text(cp, cn) } });
				return hold(encodeInfo(new Out(), o).done());
			}),
			cf_r2_delete: on("head", "R2 bucket", async (bucket, kp, kn) => {
				await bucket.delete(text(kp, kn));
				return 0;
			}),
			cf_fetch: new WebAssembly.Suspending(async (p, n) => {
				try {
					const r = decodeRequest(view(p, n));
					const res = await globalThis.fetch(r.url, { method: r.method, headers: r.headers, body: r.body.length ? r.body : undefined });
					const lines = [...res.headers].map(([k, v]) => `${k}: ${v}\n`).join("");
					return hold(new Out().u32(res.status).str(lines).bytes(new Uint8Array(await res.arrayBuffer())).done());
				} catch (e) {
					return failed(e);
				}
			}),
		},
	};
}

/** The Worker's `fetch` for a module. How large a request may be is up to who calls it. */
export function cloudflare(module) {
	const worker = createWorker(module, { imports, maxRequestBytes: Number.MAX_SAFE_INTEGER });
	return async (request, env, ctx) => {
		try {
			const response = await worker.fetch(request, env, ctx);
			return response.headers.has("x-cf-r2-bucket") ? serveR2(request, response, env) : response;
		} catch (e) {
			console.error("the module stopped:", e?.stack ?? e);
			return new Response("Internal Server Error\n", { status: 500 });
		}
	};
}
