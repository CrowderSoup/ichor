// The API of a Mastodon server: https://docs.joinmastodon.org/methods/ An id here has its server in front of it.
const MOST_PEOPLE = 1000;
const MOST_LOOKED_UP = 15;

const hostOf = (account) => account.server.slice("https://".length);
const ask = async (account, path) => (await get(`${account.server}/api/v1/${path}`)).data;
/** A post's id as its own server knows it. */
const local = (id) => encodeURIComponent(id.slice(id.lastIndexOf("/") + 1));
const isPublic = (status) => ["public", "unlisted"].includes(status.visibility) && !status.local_only;
const counts = (status) => [status.favourites_count, status.reblogs_count, status.replies_count];

/** Whose account it is. Only asked right after signing in. */
async function account({ server }) {
  const me = await ask({ server }, "accounts/verify_credentials");
  return { id: String(me.id ?? ""), name: me.display_name, handle: `${me.username}@${hostOf({ server })}`, url: me.url, photo: me.avatar };
}

/** Boosts, and replies to others, aren't asked for. */
async function posts({ account, page }) {
  const got = await get(page || `${account.server}/api/v1/accounts/${encodeURIComponent(account.id)}/statuses?limit=40&exclude_reblogs=true&exclude_replies=true`);
  return { items: got.data.filter((status) => status.id && status.created_at).map((status) => postOf(status, account)), next: got.next };
}

function postOf(status, account) {
  const of = (id) => `${hostOf(account)}/${id}`;
  // The server's own clock is right about when.
  const item = { id: of(status.id), at: status.created_at, seen: status.created_at };
  const parent = status.in_reply_to_id;
  if (status.reblog || !isPublic(status) || (parent && String(status.in_reply_to_account_id) !== account.id)) return { ...item, skip: true };
  const { url, spoiler_text: warning } = status;
  Object.assign(item, { url, uri: status.uri, html: status.content, warning, parent: parent ? of(parent) : "", tags: (status.tags ?? []).map((tag) => tag.name), counts: counts(status), pictures: [], more: [] });
  if (warning?.trim()) item.title = warning;
  if (status.poll) {
    if (status.poll.options?.length) item.more.push({ list: status.poll.options.map((option) => option.title) });
    item.more.push({ text: "See the poll on Mastodon", url });
  }
  for (const { id, type, url: whole, preview_url: preview, description } of status.media_attachments ?? []) {
    const picture = type === "image" ? whole : preview;
    if (picture && type !== "audio") item.pictures.push({ key: String(id), url: picture, alt: description });
    const what = { image: "", video: "Watch the video", gifv: "Watch the animation", audio: "Listen to the audio" }[type] ?? "See the attachment";
    if (what) item.more.push({ text: `${what} on Mastodon`, url });
  }
  const quoted = status.quote?.quoted_status;
  if (quoted) item.more.push({ quoting: `@${quoted.account?.acct ?? ""}`, url: quoted.url });
  return item;
}

/** There is no asking for several at once. */
async function gone({ account, ids }) {
  const found = [];
  for (const id of ids) {
    try {
      await ask(account, `statuses/${local(id)}`);
    } catch (error) {
      if (!error.missing) throw error;
      found.push(id);
    }
  }
  return found;
}

async function reactions({ account, id }) {
  const status = await ask(account, `statuses/${local(id)}`);
  const likes = await people(account, id, "favourited_by", status.favourites_count);
  const reposts = await people(account, id, "reblogged_by", status.reblogs_count);
  const below = status.replies_count ? ((await ask(account, `statuses/${local(id)}/context`)).descendants ?? []) : [];
  const replies = below.map((reply) => ({
    id: reply.uri, post: `${hostOf(account)}/${reply.id}`, parent: below.find((other) => other.id === reply.in_reply_to_id)?.uri, who: person(reply.account, account), mine: String(reply.account.id) === account.id,
    url: reply.url || reply.uri, at: reply.created_at, seen: reply.created_at, html: reply.content, warning: reply.spoiler_text, attached: !!reply.media_attachments?.length, hidden: !isPublic(reply) || !!reply.account.suspended,
  }));
  return { counts: counts(status), likes: likes.found, allLikes: likes.all, reposts: reposts.found, allReposts: reposts.all, replies };
}

function person(who, account) {
  // Someone on the same server is only called by their name.
  const handle = who.acct?.includes("@") ? who.acct : `${who.acct}@${hostOf(account)}`;
  return { id: who.uri || who.url, name: who.display_name, handle, url: who.url, photo: who.avatar_static || who.avatar };
}

/** Everyone who liked or boosted something, and whether that is all of them. */
async function people(account, id, list, count) {
  const found = [];
  let seen = 0;
  let next = count > 0 ? `${account.server}/api/v1/statuses/${local(id)}/${list}?limit=80` : "";
  while (next) {
    const page = await get(next);
    for (const who of page.data) if (!who.suspended) found.push({ who: person(who, account) });
    seen += page.data.length;
    next = page.data.length ? page.next : "";
    if (seen >= MOST_PEOPLE) return { found, all: !next };
  }
  return { found, all: true };
}

/** Which posts something happened to, from the notifications after the one that was last seen. */
async function news({ account, since }) {
  // min_id gives the page right after that one, so none is skipped however many there are.
  const query = since ? `min_id=${encodeURIComponent(since)}&types[]=favourite&types[]=reblog&types[]=mention&limit=40` : "limit=1";
  let notes;
  try {
    notes = await ask(account, `notifications?${query}`);
  } catch (error) {
    if (error.status !== 401 && error.status !== 403) throw error;
    throw new Error("This connection may not read notifications. Reconnect Mastodon in the admin. Until then, reactions to older posts only show up when those are read again, up to a month later.");
  }
  const next = notes.length ? String(notes[0].id) : since || "0";
  if (!since) return { ids: [], next };
  const touched = new Set();
  let looked = 0;
  for (const { type, status } of notes) {
    if (!status) continue;
    if (type !== "mention") touched.add(status.id);
    const parent = type === "mention" && status.in_reply_to_id;
    if (!parent) continue;
    touched.add(parent);
    // It may be deep in a thread, and the post that it is under is what counts.
    if (looked++ >= MOST_LOOKED_UP) continue;
    try {
      const { ancestors } = await ask(account, `statuses/${encodeURIComponent(status.id)}/context`);
      for (const above of ancestors ?? []) touched.add(above.id);
    } catch {
      // Then only what it answers is known.
    }
  }
  return { ids: [...touched].map((id) => `${hostOf(account)}/${id}`), next, more: notes.length > 0 && next !== since };
}
