// What a page asks the database hardly changes between two readers, but it asks one thing after the
// other, and each is a trip. So the Worker remembers what a page asked, and asks all of it at once
// the next time. The page itself knows nothing of this: whatever wasn't asked ahead, or was asked
// with other values, goes to the database as ever.
//
// This also notices when something was written that a public page could show (see `changed`).

const MOST_PLANS = 300;
const MOST_QUERIES = 40;
const MOST_BUNDLES = 4;
const MOST_BYTES = 100_000;
const MOST_COMPILED = 80;
const COMPILED = "compiled/";
const BUNDLE = /^themes\/bundles\/[0-9a-f]{64}\.json$/;

// Nothing of these is on a public page. A table that isn't here counts as public, so that a new one
// can only cost some speed and never show something old.
const PRIVATE = new Set(
	`accounts agent_log apps auth_clients auth_codes auth_consents auth_requests collector_states entries failed_requests feeds hidden_repos jobs
	mastodon_apps owner_key photo_downloads plugin_settings reader refresh_tokens sessions skipped_write_ups social_waiting tokens uploads visits`.split(/\s+/),
);
// When to try again, and how a try went. These change all day while no page does.
const BOOKKEEPING = /^(tries|next_try_at|next_sync_at|synced_at|avatar_tried_at|counts|updated_at|seen|shown_day|today)$/;

/** Whether a statement only reads. */
export const isRead = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql);

/** Whether a statement that writes could change a public page. */
export function isPublicWrite(sql) {
	// A plugin's own tables, and making them. A page only has what was kept of its answer, in `plugins`.
	if (/^\s*(?:INSERT\s+INTO|DELETE\s+FROM|UPDATE|CREATE\s+TABLE|ALTER\s+TABLE|CREATE\s+(?:UNIQUE\s+)?INDEX)\s+"plugin_/i.test(sql)) return false;
	const found = /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|DELETE\s+FROM|UPDATE(?:\s+OR\s+\w+)?)\s+["`[]?(\w+)/i.exec(sql);
	if (!found) return !isRead(sql);
	if (PRIVATE.has(found[1].toLowerCase())) return false;
	const set = /^\s*UPDATE\b[\s\S]*?\bSET\b([\s\S]*)$/i.exec(sql)?.[1];
	if (!set) return true;
	const columns = [];
	let depth = 0;
	let quoted = false;
	let start = 0;
	const add = (end) => columns.push(/^\s*["`[]?(\w+)/.exec(set.slice(start, end))?.[1]?.toLowerCase() ?? "");
	let i = 0;
	for (; i < set.length; i++) {
		const c = set[i];
		if (c === "'") quoted = !quoted;
		if (quoted) continue;
		if (c === "(") depth++;
		else if (c === ")") depth--;
		else if (depth === 0 && c === ",") {
			add(i);
			start = i + 1;
		} else if (depth === 0 && /^\s(WHERE|FROM|RETURNING)\b/i.test(set.slice(i, i + 11))) break;
	}
	add(i);
	return !columns.every((name) => BOOKKEEPING.test(name));
}

/** `/blog/post/hello/` is one of the pages under `/blog/post`, which ask much the same. */
function shapeOf(path) {
	const parts = path.split("/").filter(Boolean);
	const last = parts.pop() ?? "";
	return [`under:/${parts.join("/")}`, last];
}

/** Where a value is the page's own address or the last part of it, that is what is remembered. */
function general(value, path, last) {
	if (value === path) return { of: "path" };
	if (last && value === last) return { of: "last" };
	return value;
}
const special = (value, path, last) => (value?.of === "path" ? path : value?.of === "last" ? last : value);

const plans = new Map();
const bundles = new Map();
const compiled = new Map();

function keep(map, key, value, most) {
	map.delete(key);
	map.set(key, value);
	if (map.size > most) map.delete(map.keys().next().value);
}

/** For tests. */
export function forget() {
	plans.clear();
	bundles.clear();
	compiled.clear();
}

// Another machine in the same place may have learned it already.
const shared = (key) => new Request(`https://ichor.internal/ahead/${encodeURIComponent(key)}`);
async function recall(key) {
	try {
		return (await (await globalThis.caches?.default?.match(shared(key)))?.json()) ?? null;
	} catch {
		return null;
	}
}
async function tell(key, value) {
	try {
		const body = JSON.stringify(value);
		if (body.length < MOST_BYTES) await globalThis.caches?.default?.put(shared(key), new Response(body, { headers: { "cache-control": "public, max-age=86400" } }));
	} catch {}
}

/**
 * The bindings for one request. `learn` remembers what a page asked, once it is made, and
 * `changed` says whether a public page may look different now.
 */
export async function readAhead(request, env, { page = false, anyone = false } = {}) {
	const url = new URL(request.url);
	const path = url.pathname;
	const [shape, last] = shapeOf(path);
	const who = anyone ? "" : "own:";
	const exact = who + path + url.search;
	const alike = who + shape;
	let plan = null;
	if (page) {
		plan = plans.get(exact) ?? plans.get(alike)?.plan ?? null;
		// What the owner's pages ask never leaves this machine's memory.
		if (!plan && anyone) {
			const [one, many] = await Promise.all([recall(exact), recall(alike)]);
			plan = one ?? many?.plan ?? null;
			if (one) keep(plans, exact, one, MOST_PLANS);
			if (many) keep(plans, alike, many, MOST_PLANS);
		}
	}

	const db = env.DB;
	const id = (sql, values) => `${sql}\0${JSON.stringify(values)}`;
	let ready = null;
	if (plan?.length) {
		ready = new Map();
		try {
			const asked = plan.map(([sql, values]) => [sql, values.map((v) => special(v, path, last))]);
			const answers = db.batch(asked.map(([sql, values]) => db.prepare(sql).bind(...values)));
			// One that fails has every query asked the usual way, which then says what is wrong.
			const safe = answers.catch(() => null);
			asked.forEach(([sql, values], i) => ready.set(id(sql, values), safe.then((all) => all?.[i]?.results ?? null)));
		} catch {
			ready = null;
		}
	}
	const asked = [];
	let wrote = false;
	let dirty = false;
	const writes = (sql) => {
		wrote = true;
		ready = null;
		if (isPublicWrite(sql)) dirty = true;
	};

	const DB = {
		prepare(sql) {
			return {
				bind(...values) {
					return {
						async raw(options) {
							if (!isRead(sql)) {
								const rows = await db.prepare(sql).bind(...values).raw(options);
								if (rows.length > 1) writes(sql);
								else ready = null;
								return rows;
							}
							const early = ready ? await ready.get(id(sql, values)) : null;
							// It may have been written to while this waited.
							if (early && ready) {
								const columns = early.length ? Object.keys(early[0]) : [];
								asked.push([sql, values]);
								return [columns, ...early.map((row) => Object.values(row))];
							}
							const rows = await db.prepare(sql).bind(...values).raw(options);
							// Answers to a batch come by column name, so two of one name can't be told apart there.
							if (new Set(rows[0]).size === (rows[0]?.length ?? 0) && !/\bsessions\b/.test(sql)) asked.push([sql, values]);
							return rows;
						},
						async run() {
							const result = await db.prepare(sql).bind(...values).run();
							// The rows of a view that takes writes aren't counted.
							if ((result.meta?.changes ?? 1) > 0 || /\bpost_writes\b/.test(sql)) writes(sql);
							return result;
						},
						sql,
						values,
					};
				},
			};
		},
		async batch(all) {
			const results = await db.batch(all.map(({ sql, values }) => db.prepare(sql).bind(...values)));
			for (const { sql } of all) if (!isRead(sql)) writes(sql);
			return results;
		},
	};

	// A theme's bundle is named after what is in it, so it never changes.
	const files = env.FILES;
	const FILES = {
		async get(key, options) {
			// What the app made of a theme's templates (app/themes/theme.blood). It never leaves this machine's memory.
			if (key.startsWith(COMPILED)) {
				const made = compiled.get(key);
				if (made) keep(compiled, key, made, MOST_COMPILED);
				return made ?? null;
			}
			if (options || !BUNDLE.test(key)) return files.get(key, options);
			let kept = bundles.get(key);
			if (!kept) {
				const object = await files.get(key);
				if (!object) return object;
				kept = { key, etag: object.etag, httpMetadata: object.httpMetadata, size: object.size, uploaded: object.uploaded, bytes: await object.arrayBuffer() };
				keep(bundles, key, kept, MOST_BUNDLES);
			}
			return { ...kept, arrayBuffer: async () => kept.bytes };
		},
		head: (...given) => files.head(...given),
		async put(key, value, options) {
			if (!key.startsWith(COMPILED)) return files.put(key, value, options);
			const bytes = new Uint8Array(value).slice().buffer;
			const made = { key, etag: "", httpEtag: "", httpMetadata: {}, customMetadata: {}, size: bytes.byteLength, uploaded: new Date(), arrayBuffer: async () => bytes };
			keep(compiled, key, made, MOST_COMPILED);
			return made;
		},
		delete: (...given) => files.delete(...given),
		list: (...given) => files.list(...given),
	};

	return {
		env: { ...env, DB, FILES },
		changed: () => dirty,
		/** To be waited for after the response. */
		async learn() {
			if (!page || wrote || asked.length === 0) return;
			const seen = new Set();
			const now = [];
			for (const [sql, values] of asked) {
				if (values.some((v) => v !== null && typeof v === "object")) continue;
				const entry = [sql, values.map((v) => general(v, path, last))];
				const key = JSON.stringify(entry);
				if (!seen.has(key) && now.length < MOST_QUERIES) now.push(entry);
				seen.add(key);
			}
			const told = [];
			if (JSON.stringify(plans.get(exact)) !== JSON.stringify(now)) told.push([exact, now]);
			keep(plans, exact, now, MOST_PLANS);
			{
				// What two pages of a kind both asked, a third will ask too.
				const before = plans.get(alike);
				const same = before && new Set(before.last.map((e) => JSON.stringify(e)));
				const plan = before?.path === path ? before.plan : same ? now.filter((e) => same.has(JSON.stringify(e))) : now.filter(([, values]) => values.every((v) => v?.of));
				if (JSON.stringify(before?.plan) !== JSON.stringify(plan)) told.push([alike, { path, plan, last: now }]);
				keep(plans, alike, { path, plan, last: now }, MOST_PLANS);
			}
			if (anyone) await Promise.all(told.map(([key, value]) => tell(key, value)));
		},
	};
}
