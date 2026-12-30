// Bluesky's public API, which needs no sign-in: https://docs.bsky.app/docs/category/http-reference
const API = "https://public.api.bsky.app/xrpc/";
const WEB = "https://bsky.app/profile/";
const MOST_PEOPLE = 1000;

// Labels on a person or a post that ask for it not to be shown to everyone, or say that it was taken down.
const HIDING = ["!no-unauthenticated", "!hide", "!takedown", "!suspend", "!warn", "spam"];
const WARNINGS = { porn: "adult content", sexual: "sexually suggestive", nudity: "nudity", "graphic-media": "graphic media" };

/** Asks a method. A list becomes a parameter for each of its items. */
async function ask(method, params) {
  const query = Object.entries(params).flatMap(([key, value]) => [value].flat().map((v) => `${key}=${encodeURIComponent(v)}`));
  try {
    return (await get(`${API}${method}?${query.join("&")}`)).data;
  } catch (error) {
    if (error.status === 400 && error.data?.error === "NotFound") missing("Bluesky says this no longer exists.");
    throw error;
  }
}

const last = (uri) => uri.slice(uri.lastIndexOf("/") + 1);
/** A post's page, by the account's own id, so that it survives a new handle. */
const pageOf = (uri) => `${WEB}${uri.slice("at://".length).split("/")[0]}/post/${last(uri)}`;
const isHidden = (subject) => (subject?.labels ?? []).some((label) => HIDING.includes(label.val));
const counts = (post) => [post.likeCount, post.repostCount, post.replyCount];

async function account({ typed }) {
  const handle = typed.trim().replace(/^@/, "").toLowerCase();
  let who;
  try {
    who = await ask("app.bsky.actor.getProfile", { actor: handle });
  } catch (error) {
    // This is how it says that there is nobody by that name.
    if (error.status === 400) missing(`Bluesky doesn't know @${handle}.`);
    throw error;
  }
  return person(who);
}

function person(who) {
  return { id: who.did, name: who.displayName, handle: who.handle, url: WEB + who.did, photo: who.avatar?.replace("/img/avatar/", "/img/avatar_thumbnail/") };
}

async function posts({ account, page }) {
  const got = await ask("app.bsky.feed.getAuthorFeed", { actor: account.id, limit: 50, filter: "posts_and_author_threads", includePins: false, ...(page && { cursor: page }) });
  return { items: (got.feed ?? []).filter((item) => item.post?.uri?.startsWith("at://")).map((item) => postOf(item, `at://${account.id}/`)), next: got.cursor };
}

function postOf({ post, reason }, mine) {
  const { uri, record } = post;
  if (reason) return { id: uri, at: reason.indexedAt, seen: reason.indexedAt ?? post.indexedAt, skip: true };
  const times = { id: uri, at: record.createdAt, seen: post.indexedAt };
  const parent = record.reply?.parent?.uri;
  if (parent && !(parent.startsWith(mine) && record.reply.root?.uri?.startsWith(mine))) return { ...times, skip: true };
  const item = { ...times, url: pageOf(uri), parent, ...words(record), pictures: [], more: [], counts: counts(post) };
  item.warning = (record.labels?.values ?? []).map((label) => WARNINGS[label.val]).filter(Boolean).join(", ");
  item.tags = [...(record.facets ?? []).flatMap((facet) => facet.features ?? []).filter((x) => x.$type?.endsWith("#tag")).map((x) => x.tag), ...(record.tags ?? [])];
  embedded(post.embed, record.embed, item);
  return item;
}

/** A text and what is marked in it. */
function words(record) {
  const marks = [];
  for (const { index, features } of record.facets ?? []) {
    for (const x of features ?? []) {
      const at = { from: index?.byteStart, to: index?.byteEnd };
      if (x.$type?.endsWith("#link")) marks.push({ ...at, url: x.uri });
      if (x.$type?.endsWith("#mention") && x.did) marks.push({ ...at, url: WEB + x.did, mention: true });
    }
  }
  return { text: record.text, marks };
}

/** Adds what a post embeds. `view` is Bluesky's rendering of it, and `held` what the post itself has. */
function embedded(view, held, item) {
  if (!view?.$type) return;
  switch (view.$type.replace("#view", "").split(".").pop()) {
    case "recordWithMedia":
      embedded(view.media, held?.media, item);
      quote(view.record?.record, item);
      break;
    case "record":
      quote(view.record, item);
      break;
    case "images":
      // The blob's address stays the same, and the picture's may not.
      (view.images ?? []).forEach((image, i) => item.pictures.push({ key: held?.images?.[i]?.image?.ref?.$link || image.fullsize, url: image.fullsize, alt: image.alt }));
      break;
    case "external": {
      const { uri, title } = view.external;
      // Moving pictures are cards too, with what they show as the title.
      const gif = uri.startsWith("https://media.tenor.com/") ? "GIF: " : "";
      item.card = { url: uri, title: gif || title ? gif + (title || uri) : "" };
      break;
    }
    case "video":
      if (view.thumbnail) item.pictures.push({ key: view.cid || view.thumbnail, url: view.thumbnail, alt: view.alt });
      item.more.push({ text: "Watch the video on Bluesky", url: item.url });
      break;
    default:
      item.more.push({ text: "See the attachment on Bluesky", url: item.url });
  }
}

/** A link to what is quoted: a post, a feed, a list or a starter pack. Nothing if it's deleted, blocked or detached. */
function quote(it, item) {
  const uri = it?.uri ?? "";
  if (uri.includes("/app.bsky.feed.post/") && it.author?.handle) {
    item.more.push({ quoting: `@${it.author.handle}`, url: pageOf(uri) });
    return;
  }
  const name = it?.displayName || it?.record?.name || it?.name;
  const by = it?.creator?.did;
  if (!name || !by) return;
  const key = last(uri);
  if (uri.includes("/app.bsky.feed.generator/")) item.more.push({ text: name, url: `${WEB}${by}/feed/${key}` });
  else if (uri.includes("/app.bsky.graph.list/")) item.more.push({ text: name, url: `${WEB}${by}/lists/${key}` });
  else if (uri.includes("/app.bsky.graph.starterpack/")) item.more.push({ text: name, url: `https://bsky.app/starter-pack/${by}/${key}` });
}

async function gone({ ids }) {
  const { posts } = await ask("app.bsky.feed.getPosts", { uris: ids });
  // An answer without a list says nothing about what is gone.
  if (!Array.isArray(posts)) throw new Error("Bluesky sent an unexpected answer.");
  const here = new Set(posts.map((post) => post.uri));
  return ids.filter((id) => !here.has(id));
}

async function reactions({ account, id }) {
  const { thread, threadgate } = await ask("app.bsky.feed.getPostThread", { uri: id, depth: 100, parentHeight: 0 });
  const post = thread?.post;
  if (!post) missing("Bluesky says this no longer exists.");
  const likes = await people("app.bsky.feed.getLikes", id, post.likeCount, (got) => (got.likes ?? []).map((like) => ({ who: like.actor, at: like.createdAt })));
  const reposts = await people("app.bsky.feed.getRepostedBy", id, post.repostCount, (got) => (got.repostedBy ?? []).map((who) => ({ who })));
  // Replies that the owner hid there stay hidden here.
  const hidden = threadgate?.record?.hiddenReplies ?? [];
  const replies = [];
  const waiting = (thread.replies ?? []).map((node) => ({ node }));
  for (const { node, parent } of waiting) {
    // Without a post it is deleted or blocked, and Bluesky doesn't say what is below it.
    if (!node.post) continue;
    const { uri, author, record, embed, indexedAt } = node.post;
    replies.push({
      id: uri, url: pageOf(uri), parent, who: person(author), mine: author.did === account.id, at: record.createdAt, seen: indexedAt, ...words(record),
      attached: !!embed, hidden: hidden.includes(uri) || isHidden(node.post) || isHidden(author),
    });
    for (const below of node.replies ?? []) waiting.push({ node: below, parent: uri });
  }
  return { counts: counts(post), likes: likes.found, allLikes: likes.all, reposts: reposts.found, allReposts: reposts.all, replies };
}

/** Everyone who liked or reposted something, and whether that is all of them. */
async function people(method, uri, count, read) {
  const found = [];
  let seen = 0;
  let cursor;
  while (count > 0) {
    const got = await ask(method, { uri, limit: 100, ...(cursor && { cursor }) });
    const page = read(got);
    for (const { who, at } of page) if (!isHidden(who)) found.push({ who: person(who), at });
    seen += page.length;
    cursor = got.cursor;
    if (!page.length || !cursor) break;
    if (seen >= MOST_PEOPLE) return { found, all: false };
  }
  return { found, all: true };
}
