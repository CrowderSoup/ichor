// The songs that someone likes on TIDAL, each as a like, and the newest one for themes.
//
// TIDAL doesn't say when something is liked, so this looks once an hour, and once a day goes through all of them for what isn't liked any
// more. It has the songs in the order they were liked in, 20 at a time, and each page is one step of a job.

const API = "https://openapi.tidal.com/v2";
const LIKED = `${API}/userCollectionTracks/me/relationships/items?sort=-addedAt&include=items,items.artists,items.albums`;
const DAY = 86400000;
/** The first look takes what was liked in this many days. Older ones are for the owner to bring in. */
const FIRST_DAYS = 30;

const words = (x) => (typeof x === "string" ? x.trim() : "");
const timeOf = (x) => (words(x) ? Date.parse(x) : Number.NaN);
const isId = (x) => /^\d{1,19}$/.test(String(x));

/** Whose account it is. TIDAL doesn't say that with the token. */
async function account() {
  const { data } = (await get(`${API}/users/me`)).data;
  const { username, firstName, lastName } = data?.attributes ?? {};
  return { id: words(data?.id), name: [words(firstName), words(lastName)].filter(Boolean).join(" ") || words(username) || "a TIDAL member", username: words(username), photo: "" };
}

function work({ site, job, last, so_far }) {
  if (job.name === "older") return older(job, so_far);
  return job.name === "all" ? lookAtAll(so_far) : lookForNew(site, last, so_far);
}

/** Goes through what was liked since the last look, and takes off what no longer is. */
async function lookForNew(site, last, so_far) {
  const { next, until } = so_far?.until ? so_far : { next: null, until: await whereToStop(site, last) };
  const page = await liked(next);
  const here = new Map((await rows("songs", { where: { key: page.all.map((x) => x.key) } })).map((song) => [song.key, song]));
  const isNew = (song) => !here.has(song.key) || timeOf(here.get(song.key).liked) !== timeOf(song.liked);
  const unseen = page.songs.filter(isNew);
  const fresh = unseen.filter((song) => timeOf(song.liked) > timeOf(until));
  // These are on the page because there is room, and aren't news.
  const old = unseen.filter((song) => !fresh.includes(song));
  const posts = site.settings.posts_itself ? fresh : [];
  const gone = await noLongerLiked(page, !next);
  const more = page.next && timeOf(page.oldest) > timeOf(until) ? { more: { next: page.next, until } } : {};
  return { ...kept(posts, [...(posts.length ? [] : fresh), ...old]), ...taken(gone), ...more };
}

/** Takes off what isn't liked any more, as far back as there are songs here. */
async function lookAtAll(so_far) {
  const [first] = await rows("songs", { order: "liked", limit: 1 });
  if (!first) return null;
  const page = await idsLiked(so_far?.next);
  return { ...taken(await noLongerLiked(page, !so_far?.next)), ...(page.next && timeOf(page.oldest) > timeOf(first.liked) && { more: { next: page.next } }) };
}

/** Until the newest one that is here. The first time, a while back. */
async function whereToStop(site, last) {
  const [newest] = await rows("songs", { order: "-liked", limit: 1 });
  const back = (from, days) => new Date(Date.parse(from) - days * DAY).toISOString();
  return newest?.liked ?? (last ? back(last, 1) : back(site.now, FIRST_DAYS));
}

/** Brings in all that was liked since a day. What is a post already stays as it is, and so does what was deleted. */
async function older({ since }, so_far) {
  const page = await liked(so_far?.next);
  const here = new Set((await rows("songs", { where: { key: page.songs.map((song) => song.key), posted: true } })).map((song) => song.key));
  const some = page.songs.filter((song) => !here.has(song.key) && timeOf(song.liked) >= timeOf(since));
  return { ...kept(some, []), ...(page.next && timeOf(page.oldest) >= timeOf(since) && { more: { next: page.next } }) };
}

/** What to write for songs that become posts, and for those that only stay here. */
function kept(posts, others) {
  const songs = [...posts.map((song) => ({ ...song, posted: true, post: { $made: `tidal:${song.key}` } })), ...others.map((song) => ({ ...song, posted: false, post: null }))];
  return {
    ...(posts.length && { posts: posts.map(postOf) }),
    ...(songs.length && { put: { songs } }),
  };
}

const postOf = ({ key, title, artist, album, url, liked }) => ({
  source: "tidal", id: key, kind: "like", title: artist ? `${title} by ${artist}` : title, text: "", at: liked, url, of: url,
  layers: { song: { title, artist: artist || null, album: album || null, liked } },
});

const taken = (gone) => (gone.length ? { remove: { songs: gone.map((song) => song.id) }, withdraw: gone.filter((song) => song.posted).map((song) => ({ source: "tidal", id: song.key })) } : {});

/** Those that are here and would have to be on this page, but aren't. Nothing is known of what was liked before or after it. */
async function noLongerLiked({ all, newest, oldest }, isFirst) {
  // An empty list could be a fault of theirs.
  if (!all.length) return [];
  const keys = new Set(all.map((x) => x.key));
  return (await rows("songs", { where: { liked: { after: oldest, ...(!isFirst && { before: newest }) } } })).filter((song) => !keys.has(song.key));
}

// --- What TIDAL says -------------------------------------------------------------------------

/** Which songs are on one page of what is liked, newest first, and when they were. */
async function idsLiked(next) {
  const { data } = await get(next ? addressOf(next) : LIKED);
  const all = (data.data ?? []).filter((x) => x.type === "tracks" && isId(x.id) && !Number.isNaN(timeOf(x.meta?.addedAt))).map((x) => ({ key: String(x.id), liked: new Date(x.meta.addedAt).toISOString() }));
  const times = all.map((x) => x.liked).sort();
  return { all, newest: times.at(-1), oldest: times[0], next: data.links?.next || null, included: data.included ?? [] };
}

/** The same with what the songs are. Those that TIDAL has nothing more to say of are only in `all`. */
async function liked(next) {
  const { included, ...page } = await idsLiked(next);
  const about = new Map(included.map((x) => [`${x.type}/${x.id}`, x]));
  await addMissing(page.all, about);
  return { ...page, songs: page.all.map((x) => songOf(x, about)).filter((song) => song.title) };
}

/** Where the next page is. TIDAL says it from its own root, with or without the version. */
function addressOf(next) {
  if (next.startsWith("https://")) return next;
  const path = next.startsWith("/") ? next : `/${next}`;
  return path.startsWith("/v2/") ? API.slice(0, -3) + path : API + path;
}

const namesOf = (track, name, type, about) => (track?.relationships?.[name]?.data ?? []).map((x) => about.get(`${type}/${x.id}`)?.attributes).filter(Boolean);

/** Asks for the artists and albums of songs that came without. A song is still a song when that can't be had. */
async function addMissing(all, about) {
  const without = all.filter(({ key }) => !namesOf(about.get(`tracks/${key}`), "artists", "artists", about).length).map(({ key }) => key);
  for (let i = 0; i < without.length; i += 20) {
    try {
      const { data } = await get(`${API}/tracks?filter%5Bid%5D=${without.slice(i, i + 20).join(",")}&include=artists,albums`);
      for (const x of [...(data.data ?? []), ...(data.included ?? [])]) about.set(`${x.type}/${x.id}`, x);
    } catch (e) {
      if (e.again) throw e;
    }
  }
}

function songOf({ key, liked }, about) {
  const track = about.get(`tracks/${key}`);
  const { title, version, externalLinks } = track?.attributes ?? {};
  const link = (externalLinks ?? []).map((x) => words(x?.href)).find((href) => /^https:\/\/(www\.|listen\.)?tidal\.com\//.test(href));
  return {
    key, liked, url: link ?? `https://tidal.com/browse/track/${key}`,
    title: words(title) && words(version) && !title.includes(version) ? `${words(title)} (${words(version)})` : words(title),
    artist: namesOf(track, "artists", "artists", about).map((x) => words(x.name)).filter(Boolean).join(", "),
    album: words(namesOf(track, "albums", "albums", about)[0]?.title),
  };
}

// --- What themes get -------------------------------------------------------------------------

/** The newest one. Not one whose post was taken off the site. */
async function show() {
  const songs = await rows("songs", { order: "-liked", limit: 50 });
  const ids = songs.map((song) => song.post).filter(Boolean);
  const live = new Map((ids.length ? await posts({ ids }) : []).map((post) => [post.id, post.url]));
  const song = songs.find((x) => !x.posted || live.has(x.post));
  if (!song) return { live_song: null };
  const { title, artist, album, url, liked, post } = song;
  return { live_song: { title, artist, album, url, liked_at: date(liked), get_absolute_url: live.get(post) ?? url, __str__: artist ? `${title} by ${artist}` : title } };
}

// --- Bringing in older ones ------------------------------------------------------------------

const isDay = (x) => /^\d{4}-\d\d-\d\d$/.test(x ?? "") && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x);

async function page({ path }) {
  if (path) return null;
  const count = await total("songs", { where: { posted: true } });
  return {
    title: "Bring in songs", intro: `Songs keep the day that you liked them on. ${count === 1 ? "1 is" : `${count} are`} here now.`,
    form: { act: "bring", button: "Bring them in", sections: [{ fields: [{ name: "since", ask: "Liked since", type: "day", needed: true, hint: "All of them from this day on become posts." }] }] },
  };
}

async function act({ name, fields }) {
  if (name !== "bring") return null;
  if (!isDay(fields.since)) return { problems: { since: "Pick a day." } };
  const [since] = await moments([`${fields.since}T00:00`]);
  return { later: [{ name: "older", key: "older", since }], say: "Bringing them in. That can take a few minutes.", to: "" };
}
