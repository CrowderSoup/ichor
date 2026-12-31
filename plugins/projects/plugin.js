// The list of projects, a page for each, and the cards that other pages show.
//
// Nothing here looks at whether a project is public: `show` is for everyone, so Ichor leaves out those that aren't, with their commits.

const SPARKLINE_WEEKS = 14;
const RECENT_WEEKS = 26;
const VERSIONS = 20;
const FORGES = { github: "GitHub", forgejo: "Forgejo" };

/** What themes get. */
async function show({ site }) {
  const all = (await every((after) => rows("projects", { after }))).sort(byPlace);
  const families = await rows("families", { order: "place" });
  const facts = await factsOf(all, site);
  const projects = new Map(all.map((project) => [project.id, detailsOf(project, families, site)]));
  const cards = all.map(({ id }) => cardOf(projects.get(id), facts, site));

  const named = [...families.map(({ slug, name }) => ({ slug, label: name })), { slug: "", label: "Other" }];
  const list = {
    project_cards: cards, project_totals: totalsOf(cards, facts), private_count: site.hidden, featured: cards.filter((card) => card.project.featured),
    // Projects without a family come last.
    families: named.map(({ slug, label }) => ({ slug: slug || "other", label, cards: cards.filter((card) => card.family === slug) })).filter((family) => family.cards.length),
  };
  const pages = { "/projects/": { title: "Projects", has: list } };
  for (const card of cards) pages[card.url] = { title: card.project.name, text: card.project.summary, has: await pageOf(card, projects, facts, site) };

  const newest = [...facts.last.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id))[0];
  return { project_cards: cards, project_totals: list.project_totals, live_commit: newest ? { ...commitOf(newest), project: projects.get(newest.project) } : null, pages, subjects: Object.fromEntries(projects) };
}

function byPlace(a, b) {
  const [x, y] = [a.name.toLowerCase(), b.name.toLowerCase()];
  return a.place - b.place || (x < y ? -1 : x > y ? 1 : a.id - b.id);
}

/** All of a list that comes in parts. */
async function every(ask) {
  const all = [];
  for (let part = await ask(); part.length; part = await ask(part.at(-1))) {
    all.push(...part);
    if (part.length < 500) break;
  }
  return all;
}

/** Lists of what has the same `key`. */
function grouped(all, key) {
  const out = new Map();
  for (const x of all) out.has(key(x)) ? out.get(key(x)).push(x) : out.set(key(x), [x]);
  return out;
}

// --- What there is to know -------------------------------------------------------------------

/** What the pages of all projects need, asked once for all of them. */
async function factsOf(all, site) {
  const first = plus(monday(site.today), -7 * (RECENT_WEEKS - 1));
  // A computer with a wrong clock makes commits that are still to come.
  const past = { to: site.now };
  const count = async (where, by = "project") => new Map((await total("commits", { where, by })).map((x) => [String(x.by), x.total]));
  const facts = {
    first, commits: await count({ at: past }), recent: await count({ at: { from: first, ...past } }), days: await count({ at: { from: first, to: site.today } }, ["project", { at: "day" }]),
    releases: grouped(await every((after) => rows("releases", { order: "-at", after })), (release) => release.project),
    related: grouped(await every((after) => rows("related", { after })), (pair) => pair.project),
    articles: grouped(all.length ? await every((after) => posts({ kinds: ["article"], about: all.map((project) => project.id), after })) : [], (post) => post.about),
    digests: (await every((after) => posts({ kinds: ["digest"], after }))).map(({ id, key, names }) => ({ id, week: key.slice(0, 10), names })).filter((digest) => digest.week),
    last: new Map(), since: new Map(),
  };
  for (const { id } of all) {
    if (!facts.commits.has(String(id))) continue;
    const [last] = await rows("commits", { where: { project: id, at: past }, order: "-at", limit: 1 });
    facts.last.set(id, last);
    const newest = facts.releases.get(id)?.[0];
    if (newest) facts.since.set(id, await total("commits", { where: { project: id, at: { after: newest.tagged ?? newest.at } } }));
  }
  const pushed = [...facts.last.values()];
  const on = await days(pushed.map((commit) => commit.at));
  facts.pushed = pushed.filter((_, i) => on[i].slice(0, 7) === site.today.slice(0, 7)).length;
  facts.weeks = await commitsInDigests(facts.digests);
  return facts;
}

/** A digest can be about a whole family, so on a project's page it has that project's own commits. They are by project and week here. */
async function commitsInDigests(digests) {
  const wanted = new Set(digests.flatMap(({ week, names }) => names.map((project) => `${project} ${week}`)));
  if (!wanted.size) return new Map();
  const weeks = digests.map((digest) => digest.week).sort();
  const found = (await every((after) => rows("commits", { where: { at: { from: weeks[0], to: plus(weeks.at(-1), 6) } }, order: "at", after }))).filter((commit) => !isNoise(commit.subject));
  const on = await days(found.map((commit) => commit.at));
  const all = found.map((commit, i) => ({ commit, week: `${commit.project} ${monday(on[i])}` })).filter(({ week }) => wanted.has(week));
  return grouped(all, ({ week }) => week);
}

/** Commit subjects that say nothing to a reader: merges, fixups, dependency updates. */
function isNoise(subject) {
  const s = subject.toLowerCase();
  return (
    !s.trim() ||
    (s.startsWith("merge ") && (/^merge (pull request|branch|branches|tag|commit|remote-tracking branch)(?![\p{L}\p{N}_])/u.test(s) || /^merge \S+ into \S/.test(s))) ||
    /^(fixup|squash|amend)!/.test(s) ||
    /^wip[.!]*$/.test(s) ||
    /^(chore|build|fix)\((deps|deps-dev)\)!?:/.test(s) ||
    // Perhaps after "chore(x): ".
    (s.includes("bump ") && /^([\p{L}\p{N}_]+(\([^)]*\))?!?: )?bump \S+ from \S+ to \S/u.test(s))
  );
}

// --- As themes see it ------------------------------------------------------------------------

function detailsOf(project, families, site) {
  const { id, name, slug, status, description, stack, color, repo_url, live_url, runs_on, place, featured, started, logo } = project;
  const family = families.find((family) => family.id === project.family);
  // What comes from the Forgejo is shown as GitHub's, where it is mirrored.
  const forge = project.forge === "forgejo" && /^https?:\/\/github\.com(\/|$)/i.test(site.settings.mirror ?? "") ? "github" : project.forge;
  return {
    id, name, __str__: name, slug, get_absolute_url: `/projects/${slug}/`, status, get_status_display: status.charAt(0).toUpperCase() + status.slice(1), description, html: { $markdown: description }, summary: { $plain: description, most: 200 },
    family: family?.slug ?? "", get_family_display: family?.name ?? "", forge, get_forge_display: FORGES[forge] ?? "", stack, color, repo_url, live_url, runs_on, sort_order: place, featured, started_on: date(started), logo_url: logo?.url ?? "",
  };
}

function releaseOf({ id, tag, sha, at, tagged, prerelease, url, post }) {
  return { id, tag, __str__: tag, version: /^v\d/i.test(tag) ? tag.slice(1) : tag, url, sha, post_id: post, prerelease, released_at: date(at), tagged_at: date(tagged) };
}

const factsOfRelease = ({ tag, sha, at, tagged, prerelease, url }) => ({ tag, version: releaseOf({ tag }).version, sha, url, prerelease, released: at, tagged });

const commitOf = ({ id, sha, subject, url, at }) => ({ id, sha, subject, url, authored_at: date(at), __str__: `${sha.slice(0, 7)} ${subject}` });

/** A project's card. */
function cardOf(project, facts, site) {
  const { id } = project;
  const start = plus(monday(site.today), -7 * (SPARKLINE_WEEKS - 1));
  const counts = Array.from({ length: SPARKLINE_WEEKS }, (_, week) => Array.from({ length: 7 }, (_, day) => on(facts, id, plus(start, 7 * week + day))).reduce((a, b) => a + b));
  const most = Math.max(1, ...counts);
  const version = facts.releases.get(id)?.[0];
  return {
    id, project, url: project.get_absolute_url, family: project.family, version: version ? releaseOf(version) : null, commits_since: facts.since.get(id) ?? 0, last_push: date(facts.last.get(id)?.at),
    commit_count: facts.commits.get(String(id)) ?? 0, recent_commits: facts.recent.get(String(id)) ?? 0, write_ups: facts.articles.get(id)?.length ?? 0,
    sparkline: counts.map((count, week) => ({ start: date(plus(start, 7 * week)), count, percent: Math.floor((count * 100) / most) })),
  };
}

/** How many commits a project has on a day. */
const on = (facts, id, day) => facts.days.get(`${id},${day}`) ?? 0;

function totalsOf(cards, facts) {
  const sum = (of) => cards.reduce((all, card) => all + of(card), 0);
  return {
    projects: cards.length, commits: sum((card) => card.recent_commits), write_ups: sum((card) => card.write_ups), since: date(facts.first),
    pushed_this_month: facts.pushed,
  };
}

async function pageOf(card, projects, facts, site) {
  const { id } = card;
  const digests = facts.digests.filter((digest) => digest.names.includes(id));
  const last = facts.last.get(id);
  return {
    project: card.project, card, last_commit: last ? commitOf(last) : null, heatmap: heatmapOf(id, facts, site),
    timeline: {
      $posts: {
        about: [id], or: digests.map((digest) => digest.id), per: 20,
        show: [
          { value: "", label: "Everything" },
          { value: "releases", label: "Releases", kinds: ["release"] },
          { value: "posts", label: "Write-ups", not: ["release", "digest"] },
          { value: "digests", label: "Digests", kinds: ["digest"] },
        ],
      },
      each: { week: null, commit_count: 0, commits: [] },
      with: Object.fromEntries(
        digests.map((digest) => {
          const own = facts.weeks.get(`${id} ${digest.week}`) ?? [];
          return [digest.id, { week: date(digest.week), commit_count: own.length, commits: own.slice(0, 10).map(({ commit }) => commitOf(commit)) }];
        }),
      ),
    },
    // Tags without a release too. A version's post has its notes.
    changelog: (facts.releases.get(id) ?? []).slice(0, VERSIONS).map((release) => ({ release: releaseOf(release), post: release.post ? { $post: release.post } : null })),
    write_ups: { $posts: { about: [id], kinds: ["article"], limit: 5 } },
    related_projects: [...projects.values()].filter((other) => facts.related.get(id)?.some((pair) => pair.other === other.id)),
    // The busy weeks nobody wrote about are for the owner, who doesn't sign in here.
    unwritten: null,
  };
}

/** Commits per day in 26 weeks of 7 days, the last of which can be in the future. */
function heatmapOf(id, facts, site) {
  const all = Array.from({ length: 7 * RECENT_WEEKS }, (_, i) => plus(facts.first, i)).map((day) => ({ day, count: on(facts, id, day) }));
  const most = Math.max(...all.map((x) => x.count));
  // Rounded up, so that a single commit always shows.
  const cells = all.map(({ day, count }) => ({ date: date(day), count, level: most ? Math.ceil((count * 4) / most) : 0, is_future: day > site.today }));
  return { weeks: Array.from({ length: RECENT_WEEKS }, (_, week) => cells.slice(7 * week, 7 * week + 7)), start: date(facts.first), end: date(site.today), total: all.reduce((sum, x) => sum + x.count, 0) };
}

// --- Days ------------------------------------------------------------------------------------

const plus = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
/** The Monday of a day's week. */
const monday = (day) => plus(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

// --- What comes in from GitHub and Forgejo ---------------------------------------------------
//
// Webhooks bring what is new, and reading a whole history brings the rest. All of it is work in small steps, and doing one twice, or
// in another order, comes to the same. Projects that are private aren't here, so nothing is collected for them.

/** GitHub puts at most this many commits in one push event. */
const MOST_IN_PUSH = 2048;
/** Tags whose commit has to be asked for, at most, in one step. */
const MOST_LOOKUPS = 15;
const MOST_SUBJECTS = 10;
const DIGEST_TIME = "07:00";

/** A webhook came in. Only what matters of it is kept, for `work`. */
function hook({ name, event, body }) {
  const { repository: repo } = body;
  if (!repo || typeof repo !== "object" || Array.isArray(repo)) return {};
  const said = { repo: only(repo, ["id", "full_name", "html_url", "default_branch", "private", "internal", "visibility"]) };
  if (event === "push") {
    const commits = Array.isArray(body.commits) ? body.commits.map(hookCommit) : [];
    said.push = { ...only(body, ["ref", "before", "after", "forced", "total_commits"]), count: commits.filter(Boolean).length, commits: unique(commits.filter(Boolean)), head: hookCommit(body.head_commit) };
  } else if (event === "release" && body.release && typeof body.release === "object") {
    said.release = { ...releaseFacts(body.release), gone: ["deleted", "unpublished"].includes(body.action) };
  }
  return { later: [{ name, ...said }] };
}

const only = (from, names) => Object.fromEntries(names.filter((name) => name in from).map((name) => [name, from[name]]));
const unique = (commits) => [...new Map(commits.map((commit) => [commit.sha, commit])).values()];

function work({ site, job, so_far, id }) {
  if (job.name === "history") return history(site, job, so_far, id);
  if (job.name === "digests") return digests(site, job);
  return event(site, job);
}

const text = (x, most = 255) => (typeof x === "string" ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, most) : "");
const web = (x) => (typeof x === "string" && /^https?:\/\/[^\s<>"\\]+$/i.test(x) ? x : "");
/** A moment that says its own time zone, or "". */
const time = (x) => (typeof x === "string" && /^(19[7-9]\d|2[01]\d\d)-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/i.test(x) && !Number.isNaN(Date.parse(x)) && !x.startsWith("1970") ? new Date(Date.parse(x)).toISOString() : "");
/** A commit's id, or "" for anything else, such as the zeros that stand for "nothing". */
const shaOf = (x) => (typeof x === "string" && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(x) && !/^0+$/.test(x) ? x : "");

function commitFrom(sha, message, at, url) {
  if (!shaOf(sha) || !time(at)) return null;
  return { sha, subject: text(String(message ?? "").trim().split("\n")[0]), at: time(at), url: web(url) };
}
const hookCommit = (c) => (c && typeof c === "object" ? commitFrom(c.id, c.message, c.author?.date ?? c.timestamp, c.url) : null);
const apiCommit = (c) => commitFrom(c?.sha, c?.commit?.message, c?.commit?.author?.date, c?.html_url);

function releaseFacts(r) {
  const tag = text(r.tag_name);
  return { id: Number.isInteger(r.id) && tag && !tag.includes("\n") ? String(r.id) : "", tag, name: text(r.name), body: typeof r.body === "string" ? r.body : "", url: web(r.html_url), draft: r.draft === true, prerelease: r.prerelease === true, at: time(r.published_at) || time(r.created_at) };
}

function repoFacts(r) {
  // Only a clear "public" counts as public.
  return { id: Number.isInteger(r.id) ? String(r.id) : "", name: text(r.full_name), url: web(r.html_url), branch: text(r.default_branch), private: r.private !== false || r.internal === true || !!(r.visibility && r.visibility !== "public") };
}

/** Where a project's repo is in its forge's API. */
function api(site, project) {
  if (project.forge === "github") return `https://api.github.com/repos/${project.repo}`;
  if (!site.settings.forgejo) throw new Error("This site doesn't know where your Forgejo is. Set it on the Projects page under Connections.");
  return `${site.settings.forgejo.replace(/\/+$/, "")}/api/v1/repos/${project.repo}`;
}

/** The public project of a repo, and what changes about it.
 *
 * The forge's own id survives a new name, so it wins. A name whose project has another id is a different repo that took over an old name. */
async function projectOf(forge, repo) {
  const all = (await every((after) => rows("projects", { where: { forge }, after }))).filter((p) => p.repo);
  const same = (p) => p.repo.toLowerCase() === repo.name.toLowerCase();
  const found = all.find((p) => repo.id && p.repo_id === repo.id) ?? all.find((p) => repo.name && same(p) && (!p.repo_id || !repo.id));
  if (!found) return {};
  const now = { ...found, repo_id: repo.id || found.repo_id, hidden: repo.private };
  if (repo.name && !all.some((p) => p.id !== found.id && same(p))) now.repo = repo.name;
  if (!repo.private && repo.branch) now.branch = repo.branch;
  const { id, revision, repo_id, repo: name, branch, hidden } = now;
  const changed = repo_id !== found.repo_id || name !== found.repo || branch !== found.branch || hidden !== found.hidden;
  return { project: now, change: changed ? { projects: [{ id, revision, repo_id, repo: name, branch, hidden }] } : {} };
}

/** Works through one event. */
async function event(site, job) {
  const repo = repoFacts(job.repo);
  const { project, change } = await projectOf(job.name, repo);
  if (!project) return null;
  if (repo.private) return { change };
  if (job.release) return releaseEvent(site, project, repo, job.release, change);
  const { push } = job;
  if (!push) return { change };
  const ref = typeof push.ref === "string" ? push.ref : "";
  const [before, after] = [shaOf(push.before), shaOf(push.after)];
  if (ref.startsWith("refs/tags/")) {
    const tag = text(ref.slice(10));
    if (!after) return { change, remove: { releases: { where: { project: project.id, tag, release_id: "" } } } };
    if (!push.head) return { change };
    const versions = await versionsOf(project);
    versions.tag(tag, push.head.sha, push.head.at, repo.url);
    return versions.result({ change });
  }
  if (!after || ref !== `refs/heads/${project.branch}`) return { change };

  // What came with the event is kept first, so a forge that can't be reached costs only the rest.
  const fill = { commits: push.commits.map((commit) => ({ project: project.id, ...commit })) };
  const missed = Number.isInteger(push.total_commits) ? push.count < push.total_commits : push.count >= MOST_IN_PUSH;
  // A first push. Reading the history brings all of it.
  if (missed && !before) return { change, fill, later: [{ name: "history", key: project.id }] };
  // Forgejo doesn't say whether a push was forced, so ask it if possible.
  const forced = typeof push.forced === "boolean" ? push.forced : job.name === "forgejo" && !!site.settings.forgejo;
  const out = { change, fill };
  try {
    if (missed) out.put = { commits: rowsFor(project, await compared(site, project, before, after)) };
    // Compared with the branch as it is now and not with this push, so that an old event that arrives again can't remove commits
    // that have come back.
    if (forced && before) {
      const dropped = await compared(site, project, project.branch, before);
      if (dropped.length) {
        out.remove = { commits: { where: { project: project.id, sha: dropped.map((commit) => commit.sha) } } };
        const gone = new Set(dropped.map((commit) => commit.sha));
        fill.commits = fill.commits.filter((commit) => !gone.has(commit.sha));
      }
    }
  } catch (e) {
    out.trouble = { why: e.message, again: !!e.again };
  }
  return out;
}

const rowsFor = (project, commits, more) => unique(commits).map((commit) => ({ project: project.id, ...commit, ...more }));

/** The commits that lead to `head` but not to `base`. */
async function compared(site, project, base, head) {
  const github = project.forge === "github";
  const at = `${api(site, project)}/compare/${path(base)}...${path(head)}`;
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const { data } = await get(`${at}?${github ? `per_page=100&page=${page}` : "verification=false&files=false"}`);
    const items = Array.isArray(data?.commits) ? data.commits : [];
    out.push(...items.map(apiCommit).filter(Boolean));
    if (!github || items.length < 100) break;
  }
  return out;
}
const path = (x) => x.split("/").map(encodeURIComponent).join("/");

// --- Releases and version tags ---------------------------------------------------------------
//
// A release or prerelease that is published becomes a post. A version tag without one is only remembered as the latest version: it has
// nothing to say. Other tags are nothing.

/** What follows the numbers of a version tag such as v1.2 or 1.2.0-rc1, or null for other tags. */
const suffixOf = (tag) => /^v?\d+(?:\.\d+){1,3}((?:[-+.]?[0-9a-z][0-9a-z.+-]*)?)$/i.exec(tag)?.[1] ?? null;
const isEarly = (suffix) => /^-|^[._]?(a|b|c|rc|dev|pre)/i.test(suffix);

/** All versions of a project, to change them in memory and see what is different in the end. */
async function versionsOf(project) {
  const before = new Map((await every((after) => rows("releases", { where: { project: project.id }, after }))).map((v) => [v.id, v]));
  const all = [...before.values()].map((v) => ({ ...v }));
  const [made, withdraw] = [[], []];
  // The repo's id and the tag, so that one version has one post even if the release is deleted and made again, or the project is.
  const idOf = (tag) => `${project.repo_id || project.repo}:${tag}`.slice(0, 255);
  const drop = (v) => all.splice(all.indexOf(v), 1);
  return {
    all,
    tag(tag, sha, at, url) {
      const suffix = suffixOf(tag);
      let v = all.find((x) => x.tag === tag);
      // Not a version, unless a release made it one.
      if (!v && suffix === null) return;
      if (!v) all.push((v = { project: project.id, tag, release_id: "", source_id: "", post: null, url: url ? `${url}/releases/tag/${path(tag)}` : "" }));
      Object.assign(v, { sha, tagged: at });
      if (!v.release_id) Object.assign(v, { at }, suffix === null ? {} : { prerelease: isEarly(suffix) });
    },
    async release(r, url) {
      if (!r.id || r.draft || !r.at) return;
      // By its id, which survives another tag, or by its tag.
      let v = all.find((x) => x.release_id === r.id) ?? all.find((x) => x.tag === r.tag);
      if (!v) all.push((v = { project: project.id, sha: "", tagged: null, source_id: "" }));
      // It may have moved to a tag that was known on its own. There is one version per tag.
      const other = all.find((x) => x !== v && x.tag === r.tag);
      if (other) Object.assign(v, { sha: other.sha, tagged: other.tagged }), drop(other);
      if (!v.source_id) {
        v.source_id = idOf(r.tag);
        // Another release had this tag, and has since moved to a different one.
        if (all.some((x) => x !== v && x.source_id === v.source_id)) v.source_id += `#${r.id}`;
      }
      Object.assign(v, { tag: r.tag, release_id: r.id, prerelease: r.prerelease, url: r.url || (url ? `${url}/releases/tag/${path(r.tag)}` : ""), at: r.at, post: { $made: `${project.forge}:${v.source_id}` } });
      made.push({ v, source: project.forge, id: v.source_id, kind: "release", title: `${project.name} ${r.tag}`, text: await notesOf(project, r), at: r.at, url: v.url, about: project.id, names: [project.id], slug: `${project.slug} ${r.tag}`.replaceAll(".", "-") });
    },
    /** A release that is gone, or a draft again. A version tag stays known. */
    gone(id) {
      const v = all.find((x) => x.release_id === id);
      if (!v) return;
      withdraw.push({ source: project.forge, id: v.source_id });
      if (suffixOf(v.tag) === null) drop(v);
      else v.release_id = "";
    },
    result(more = {}) {
      const kept = new Set(all.map((v) => v.id));
      const same = (v, was) => Object.keys(v).every((key) => JSON.stringify(v[key]) === JSON.stringify(was[key]));
      const posts = made.map(({ v, ...post }) => ({ ...post, layers: { release: factsOfRelease(v) } }));
      return {
        ...more, posts, withdraw, add: { releases: all.filter((v) => !v.id) }, remove: { releases: [...before.keys()].filter((id) => !kept.has(id)) },
        change: { ...more.change, releases: all.filter((v) => v.id && !same(v, before.get(v.id))) },
      };
    },
  };
}

async function notesOf(project, r) {
  const [notes] = await clean([r.body]);
  const [name, tag] = await escape([r.name, r.tag]);
  const plain = r.name.toLowerCase();
  // Most releases are named after the tag, which the title has already.
  const rest = (plain.startsWith(project.name.toLowerCase()) ? plain.slice(project.name.length) : plain).replace(/^[ v]+|[ v]+$/g, "");
  const said = r.name && rest !== r.tag.toLowerCase().replace(/^v+/, "") ? `**${name}**\n\n${notes}`.trim() : notes;
  return said || `Released ${tag}.`;
}

/** Events are hints. The release is read again from the forge if possible, so that late or repeated ones can't bring back old text or
 * a deleted release. */
async function releaseEvent(site, project, repo, told, change) {
  if (!told.id) return { change };
  const versions = await versionsOf(project);
  let [now, gone] = [told, told.gone];
  try {
    const { data } = await get(`${api(site, project)}/releases/${told.id}`);
    const read = releaseFacts(data ?? {});
    if (read.id) [now, gone] = [read, read.draft];
  } catch (e) {
    // Deleted, unless the forge is only slow to show a new one. For other trouble, go by the event.
    if (e.missing && !gone) gone = versions.all.some((v) => v.tag === told.tag && v.source_id && !v.release_id);
  }
  if (gone) versions.gone(told.id);
  else await versions.release(now, repo.url);
  return versions.result({ change });
}

// --- A whole history -------------------------------------------------------------------------

/** One page of a repo's commits, then of its releases, then of its tags. */
async function history(site, job, { stage, page = 1, newest = 0, url = "", from = 0 }, id) {
  const project = await row("projects", job.key);
  if (!project?.repo) return null;
  const at = api(site, project);
  if (!stage) {
    const repo = repoFacts((await get(at)).data ?? {});
    const { project: its, change } = await projectOf(project.forge, repo);
    if (repo.private) return { change, trouble: { why: `The repo of ${project.name} is private, so nothing was collected.` } };
    if (its?.id !== project.id) return { trouble: { why: `The repo name of ${project.name} now belongs to a different repo.` } };
    const [last] = await rows("commits", { where: { project: project.id }, order: "-id", limit: 1 });
    return { change, more: { stage: "commits", page: 1, newest: last?.id ?? 0, url: repo.url } };
  }
  if (stage === "gone") {
    const where = { project: project.id, seen: id };
    const remove = (await total("commits", { where })) ? { commits: { where: { project: project.id, id: { to: newest }, seen: { before: id } } } } : {};
    return { remove, more: { stage: "releases", url } };
  }
  const github = project.forge === "github";
  // Each release is a post to write, so there are fewer on a page.
  const size = stage === "releases" ? 10 : github ? 100 : 50;
  const which = stage === "commits" ? `sha=${encodeURIComponent(project.branch)}${github ? "" : "&stat=false&verification=false&files=false"}&` : "";
  const { data: items } = await get(`${at}/${stage}?${which}${github ? "per_page" : "limit"}=${size}&page=${page}`);
  if (!Array.isArray(items)) throw new Error(`${FORGES[project.forge]} sent an unexpected answer.`);
  // A server may allow fewer on a page than were asked for, but GitHub is known.
  const last = !items.length || (github && items.length < size) || page >= 1000;

  if (stage === "commits") {
    const put = { commits: rowsFor(project, items.map(apiCommit).filter(Boolean), { seen: id }) };
    if (!last) return { put, more: { stage, page: page + 1, newest, url } };
    // Those that this didn't see have left the branch, except what a webhook added meanwhile.
    return { put, more: { stage: "gone", newest, url } };
  }
  const versions = await versionsOf(project);
  if (stage === "releases") {
    for (const item of items) await versions.release(releaseFacts(item), url);
    return versions.result({ more: last ? { stage: "tags", url } : { stage, page: page + 1, url } });
  }
  let asked = 0;
  for (const [i, item] of items.entries()) {
    const [tag, sha] = [text(item?.name), shaOf(item?.commit?.sha)];
    const known = versions.all.find((v) => v.tag === tag);
    if (i < from || !tag || !sha || (known ? known.sha === sha && known.tagged : suffixOf(tag) === null)) continue;
    if (asked++ >= MOST_LOOKUPS) return versions.result({ more: { stage, page, url, from: i } });
    // Forgejo says when the commit was made. Otherwise it may be here, or can be asked for.
    let when = time(item.commit.created) || (await rows("commits", { where: { project: project.id, sha }, limit: 1 }))[0]?.at;
    if (!when) {
      try {
        when = apiCommit((await get(github ? `${at}/commits/${sha}` : `${at}/git/commits/${sha}?stat=false&verification=false&files=false`)).data)?.at;
      } catch (e) {
        if (e.again) throw e;
      }
    }
    if (when) versions.tag(tag, sha, when, url);
  }
  return versions.result(last ? {} : { more: { stage, page: page + 1, url } });
}

// --- Weekly digests --------------------------------------------------------------------------
//
// One post per family of projects for a week's commits. A project without a family gets one of its own. Weeks start on Monday, and a
// digest is dated 7:00 on the Monday after. This runs every morning, so that a missed Monday is made up for, and late commits are added
// to last week's digest unless it was edited or deleted.

async function digests(site, { weeks }) {
  if (!weeks) {
    const week = plus(monday(site.today), -7);
    const [due] = await moments([`${plus(week, 7)}T${DIGEST_TIME}`]);
    weeks = [due <= site.now ? week : plus(week, -7)];
  }
  const all = (await every((after) => rows("projects", { after }))).filter((project) => !project.hidden).sort(byPlace);
  const families = await rows("families");
  const there = await every((after) => posts({ kinds: ["digest"], after }));
  const out = [];
  for (const week of weeks) {
    const commits = grouped((await every((after) => rows("commits", { where: { at: { from: week, to: plus(week, 6) } }, order: "at", after }))).filter((commit) => !isNoise(commit.subject)), (commit) => commit.project);
    const groups = new Map();
    for (const project of all) {
      const own = commits.get(project.id);
      if (!own) continue;
      const family = families.find((x) => x.id === project.family);
      const key = `${week}:${family?.slug ?? `project-${project.id}`}`;
      // A project that changed its family since stays in the digest that it is already in.
      const its = there.filter((post) => post.key.startsWith(`${week}:`) && post.names.includes(project.id)).map((post) => post.key);
      if (its.length && !its.includes(key)) continue;
      if (!groups.has(key)) groups.set(key, { name: family?.name ?? project.name, projects: [], sections: [] });
      const [name, ...subjects] = await escape([project.name, ...own.slice(0, MOST_SUBJECTS).map((commit) => commit.subject)]);
      const lines = subjects.map((subject, i) => `- ${subject} (${linked(own[i].sha.slice(0, 7), own[i].url)})`);
      if (own.length > MOST_SUBJECTS) lines.push(`- and ${own.length - MOST_SUBJECTS} more`);
      groups.get(key).projects.push(project.id);
      groups.get(key).sections.push(`### ${name}\n\n${own.length} commit${own.length === 1 ? "" : "s"}\n\n${lines.join("\n")}`);
    }
    const [at] = await moments([`${plus(week, 7)}T${DIGEST_TIME}`]);
    for (const [id, { name, projects, sections }] of groups)
      out.push({ source: "digest", id, kind: "digest", title: `${name}: week of ${long(week)}`, text: sections.join("\n\n"), at, slug: `${name} week of ${week}`, about: projects.length === 1 ? projects[0] : null, names: projects });
  }
  return { posts: out };
}

const linked = (label, url) => (url ? `[${label}](${url.replaceAll("(", "%28").replaceAll(")", "%29")})` : label);
const MONTHS = "January February March April May June July August September October November December".split(" ");
function long(day) {
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[month - 1]} ${date}, ${year}`;
}

// --- The admin -------------------------------------------------------------------------------

const STATUSES = ["active", "maintained", "paused", "retired"].map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));
/** Addresses of screens, which no project can have. */
const SCREENS = ["new", "from-repo", "families", "do", "undo"];
/** A week is busy with this many commits that say something, and is let go after so many weeks. */
const BUSY_COMMITS = 8;
const LOOK_BACK_WEEKS = 8;
const LOGO_NAMES = ["logo", "icon", "favicon"];
const LOGO_TYPES = ["svg", "png", "webp"];
const MOST_LOGO = 1048576;
const ON_ITS_WAY = " Its commits and releases will show up in a few minutes.";

const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const cut = (s, most) => ([...s].length > most ? `${[...s].slice(0, most - 1).join("")}…` : s);
const short = (day) => `${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)} ${Number(day.slice(8))}`;
const faceOf = (project) => ({ url: project.logo?.url ?? "", color: project.color, name: project.name });
const draftOf = (project, week) => `/admin/posts/new/?project=${encodeURIComponent(project.slug)}&week=${week}`;
const everyProject = async () => (await every((after) => rows("projects", { after }))).sort(byPlace);
const everyFamily = () => rows("families", { order: "place" });
const repoOf = (project) => project.repo_url || project.repo;

/** The newest busy week that nobody wrote about, of each public project that has one. An article or a note about the project since that
 * week began is what makes it go away, or skipping it. The busiest come first. */
async function unwrittenWeeks(all, site) {
  const projects = new Map(all.filter((project) => project.public).map((project) => [project.id, project]));
  const now = monday(site.today);
  const from = plus(now, -7 * LOOK_BACK_WEEKS);
  const written = new Map();
  for (const post of await every((after) => posts({ kinds: ["article", "note"], about: [...projects.keys()], from, after }))) if (!written.has(post.about)) written.set(post.about, post.day);
  // The database counts, so that only weeks that could be it are read. Noise is a matter of words, which it can't tell.
  const busy = (await total("commits", { where: { at: { from, to: plus(now, -1) } }, by: ["project", { at: "week" }] }))
    .map(({ by: [id, week], total: commits }) => ({ id, week, commits }))
    .filter(({ id, week, commits }) => commits >= BUSY_COMMITS && projects.has(id) && !(projects.get(id).skipped >= week) && !(written.get(id) >= week));
  const out = new Map();
  for (const week of [...new Set(busy.map((x) => x.week))].sort().reverse()) {
    const ids = busy.filter((x) => x.week === week && !out.has(x.id)).map((x) => x.id);
    if (!ids.length) continue;
    const real = (await every((after) => rows("commits", { where: { project: ids, at: { from: week, to: plus(week, 6) } }, after }))).filter((commit) => !isNoise(commit.subject));
    for (const [id, commits] of grouped(real, (commit) => commit.project)) if (commits.length >= BUSY_COMMITS) out.set(id, { project: projects.get(id), week, count: commits.length });
  }
  return [...out.values()].sort((a, b) => b.count - a.count || a.project.id - b.project.id);
}

/** What needs the owner, and what came in since yesterday. */
async function today({ site }) {
  const all = await everyProject();
  const needs = all.filter((project) => project.hidden && project.public).map((project) => ({ face: faceOf(project), title: `${project.name}'s repo went private`, line: "The project is still public here", actions: [{ label: "Decide", to: project.slug }] }));
  for (const { project, week, count: commits } of await unwrittenWeeks(all, site))
    needs.push({
      face: faceOf(project), title: `You haven't written about ${project.name}`, line: `${commits} commits the week of ${short(week)}`,
      actions: [{ label: "Draft it", url: draftOf(project, week) }, { label: "Skip", act: "skip", id: project.id, fields: { week } }],
    });
  const since = new Date(Date.parse(site.now) - 86400000).toISOString();
  const came = [];
  for (const [id, commits] of grouped(await every((after) => rows("commits", { where: { at: { from: since, to: site.now } }, order: "-at", after })), (commit) => commit.project)) {
    const project = all.find((project) => project.id === id);
    came.push({
      face: faceOf(project), title: `${count(commits.length, "commit")} to ${project.name}`, at: commits[0].at, tag: project.public ? "next digest" : "private",
      line: `${cut(commits[0].subject, 70)}${commits.length > 1 ? ` and ${commits.length - 1} more` : ""}`,
    });
  }
  return needs.length || came.length ? { needs, came } : null;
}

async function page({ site, path }) {
  if (path === "") return list(site);
  if (path === "families") return familiesPage();
  if (path === "from-repo")
    return {
      title: "Add from a repo", intro: "The name, description and logo fill in. You can change them after.", back: { label: "Projects", to: "" },
      form: { act: "from_repo", button: "Add it", sections: [{ fields: [{ name: "repo", ask: "Repository", example: "github.com/you/thing", needed: true, wide: true }] }] },
      actions: [{ label: "It has no repo", to: "new" }],
    };
  if (path === "new") return editing(site, null);
  const [project] = await rows("projects", { where: { slug: path } });
  return project ? editing(site, project) : null;
}

async function list(site) {
  const all = await everyProject();
  const intro = "Drag to set the order on your site. Commits and releases arrive by themselves.";
  const actions = [{ label: "Families", to: "families", look: "link" }, { label: "Add by hand", to: "new", look: "ghost" }, { label: "Add from a repo", to: "from-repo" }];
  if (!all.length) return { title: "Projects", intro, actions, empty: { title: "No projects yet.", text: "Each one gets its own page, with the posts you write about it." } };
  const families = await everyFamily();
  const commits = new Map((await total("commits", { by: "project" })).map((x) => [String(x.by), x.total]));
  const written = grouped(await every((after) => posts({ kinds: ["article", "note"], about: all.map((project) => project.id), after })), (post) => post.about);
  const quiet = new Map((await unwrittenWeeks(all, site)).map((x) => [x.project.id, x]));
  const could = (project) => {
    const week = quiet.get(project.id);
    if (week) return { text: `${week.count} commits, nothing written`, url: draftOf(project, week.week) };
    if (project.public && !project.description) return { text: "A description", quiet: true };
    return { text: project.public && !project.logo ? "A logo" : "", quiet: true };
  };
  return {
    title: "Projects", intro, actions,
    table: {
      order: "order", groups: families.filter((family) => all.some((project) => project.family === family.id)).map((family) => ({ value: family.slug, label: family.name })),
      columns: [{ label: "Project" }, { label: "Status", wide: true }, { label: "Homepage" }, { label: "Commits", wide: true }, { label: "Written", wide: true }, { label: "Could use", wide: true }],
      rows: all.map((project) => ({
        id: project.id, name: project.name, group: familyOf(project, families),
        cells: [
          { face: faceOf(project), text: project.name, to: project.slug }, { tag: { label: project.status, good: project.status === "active" } },
          project.public ? { switch: { act: "feature", id: project.id, name: "featured", label: `Show ${project.name} on the homepage`, on: project.featured } } : { tag: { label: "private" } },
          { text: commits.get(String(project.id)) ?? "", mono: true }, { text: written.has(project.id) ? count(written.get(project.id).length, "post") : "", mono: true }, could(project),
        ],
      })),
    },
  };
}

async function familiesPage() {
  return {
    title: "Families", intro: "Projects that belong together. They stand together on your site, and have one weekly digest.", back: { label: "Projects", to: "" },
    form: {
      act: "families", button: "Save",
      sections: [{ fields: [{ name: "families", type: "rows", value: await everyFamily(), fields: [{ name: "name", ask: "Name", most: 64 }, { name: "place", ask: "Order", type: "number" }] }] }],
    },
  };
}

/** What a card says of a project: its text without Markdown's marks. */
const plainOf = (markdown) => cut(markdown.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#>]/g, "").trim(), 200);

async function editing(site, before) {
  const project = before ?? { id: null, name: "", slug: "", status: "active", description: "", family: null, stack: [], logo: null, color: "", repo: "", repo_url: "", forge: "", branch: "main", live_url: "", started: null, runs_on: "", public: false, featured: false };
  const { id, name, slug, status, description, family, stack, logo, color, repo, branch, live_url, started, runs_on, featured } = project;
  const others = (await everyProject()).filter((other) => other.id !== id);
  const related = id ? (await every((after) => rows("related", { where: { project: id }, after }))).map((pair) => pair.other) : [];
  const [last] = id ? await rows("commits", { where: { project: id, at: { to: site.now } }, order: "-at", limit: 1 }) : [];
  const [version] = id ? await rows("releases", { where: { project: id }, order: "-at", limit: 1 }) : [];
  const pushed = last ? `last push ${short((await days([last.at]))[0])}` : "";
  const card = {
    title: "Its card", note: "live preview",
    preview: { face: faceOf(project), title: name, tag: version?.tag ?? "", text: plainOf(description), pill: status, from: { title: "name", text: "description", pill: "status", color: "color" } },
    switch: project.public ? { act: "feature", id, name: "featured", label: "Show it on the homepage", on: featured } : null,
  };
  const seen = project.public
    ? { text: "Everyone. Its name, commits and releases are on your site.", actions: [{ label: "Make it private", act: "visibility", id, fields: { public: "" }, look: "ghost" }] }
    : { text: "Only you.", actions: [{ label: "Make it public", act: "visibility", id, fields: { public: "yes" }, look: "hot", first: `Everyone will see its name, description, links${repo ? ", commit messages" : ""}, and that its posts belong to it.` }] };
  return {
    title: name || "New project", back: { label: "Projects", to: "" }, face: id ? faceOf(project) : null, mono: [repo, pushed].filter(Boolean).join(" · "),
    tags: id ? [{ label: project.public ? "public" : "private", good: project.public }] : [],
    actions: project.public ? [{ label: "View page ↗", url: `/projects/${slug}/`, look: "ghost" }] : [],
    warning: project.hidden ? "Its repo turned private, so nothing new is collected. What the site already shows is still up." : "",
    side: id ? [card, { title: "Written about it", none: "Nothing yet.", posts: { about: id, slug } }, { title: "Who can see it", ...seen }] : [card],
    form: {
      act: "save", id, button: "Save", bar: true, remove: id ? { label: "Delete this project", act: "delete", id } : null,
      sections: [
        {
          title: "What people see",
          fields: [
            { name: "name", ask: "Name", value: name, most: 255, needed: true }, { name: "status", ask: "Status", type: "choice", value: status, choices: STATUSES },
            { name: "description", ask: "What it is", type: "long", lines: 4, value: description, wide: true, hint: "Cards show the start of it. Its own page shows all of it, Markdown included." },
            { name: "family", ask: "Family", type: "choice", value: family ?? "", choices: [{ value: "", label: "None" }, ...(await everyFamily()).map((x) => ({ value: x.id, label: x.name }))] },
            { name: "stack", ask: "Built with", value: stack.join(", "), hint: "Separated by commas." },
          ],
        },
        {
          title: "Logo",
          fields: [
            { name: "logo", ask: "Pick a file", type: "picture", face: id ? faceOf(project) : null, find: repo ? { label: "Get it from the repo", act: "find_logo", id } : null, hint: "Square works best. SVG, PNG, WebP or JPEG, up to 1 MB." },
            { name: "color", ask: "Color", value: color, most: 7, example: "#d56b30", hint: "Without a logo, it shows its first letter on this color." },
          ],
        },
        {
          title: "Repo and details",
          fields: [
            { name: "repo", ask: "Repository", value: repoOf(project), wide: true, hint: "On GitHub or your Forgejo, its commits and releases show on the project's page." },
            { name: "branch", ask: "Branch", value: branch, most: 255 }, { name: "live_url", ask: "Live at", type: "url", value: live_url },
            { name: "started", ask: "Started", type: "day", value: started }, { name: "runs_on", ask: "Runs on", value: runs_on, most: 255, hint: "Where it runs, e.g. a Raspberry Pi 5." },
            { name: "slug", ask: "Address, after /projects/", value: slug, most: 255 },
            ...(others.length ? [{ name: "related", ask: "Goes with", type: "choices", value: related, choices: others.map((other) => ({ value: other.id, label: other.name })) }] : []),
          ],
        },
      ],
    },
  };
}

// --- What someone does -----------------------------------------------------------------------

async function act({ site, name, id, fields }) {
  if (name === "order") return order(fields.order);
  if (name === "families") return saveFamilies(fields.families ?? []);
  if (name === "from_repo") return fromRepo(site, fields.repo);
  const project = id ? await row("projects", id) : null;
  if (name === "save" && (project || !id)) return save(site, project, fields);
  if (!project) return null;
  const { revision, slug } = project;
  if (name === "feature") return { change: { projects: [{ id, revision, featured: !!fields.featured }] }, say: `${project.name} is ${fields.featured ? "on" : "off"} your homepage.` };
  if (name === "visibility") {
    const open = fields.public === "yes";
    const collects = open && project.forge && project.repo;
    return { change: { projects: [{ id, revision, public: open }] }, ...(collects && { later: [{ name: "history", key: id }] }), ...(!open && (await withoutIt(id))), say: open ? `${project.name} is public now.${collects ? ON_ITS_WAY : ""}` : `${project.name} is private now. Nobody else can see it.` };
  }
  if (name === "find_logo" && project.repo) {
    const logo = await findLogo(site, project);
    if (!logo) return { say: "No logo.svg, logo.png or icon in the repo.", warn: true };
    return { files: [{ as: "logo", base64: logo, alt: `${project.name} logo` }], change: { projects: [{ id, revision, logo: "logo" }] }, say: "Got the logo from the repo." };
  }
  if (name === "skip" && isDay(fields.week)) return { change: { projects: [{ id, revision, skipped: monday(fields.week) }] }, say: `Skipped. You'll only hear about newer weeks of ${project.name}.`, to: slug };
  // Its commits are read again if this is undone.
  if (name === "delete") return { remove: { projects: [id] }, undone: project.public && project.repo ? [{ name: "history", key: id }] : [], say: `Deleted ${project.name}. Its posts are still here, without a project.`, to: "" };
  return null;
}

/** Digests that name a project are written again without it, and with it if that is undone. */
async function withoutIt(id) {
  const named = (await every((after) => posts({ kinds: ["digest"], after }))).filter((post) => post.names.includes(id) && post.about !== id);
  const weeks = [...new Set(named.map((post) => post.key.slice(0, 10)))];
  const later = Array.from({ length: Math.ceil(weeks.length / 8) }, (_, i) => ({ name: "digests", key: `again-${i}`, weeks: weeks.slice(8 * i, 8 * i + 8) }));
  return { later, undone: later };
}

/** One added meanwhile isn't in the list; new ones come first. */
async function order(given) {
  const ids = (given ?? "").split(",").map(Number);
  const change = (await everyProject()).map(({ id, revision, place }) => ({ id, revision, place, to: ids.indexOf(id) + 1 })).filter((x) => x.place !== x.to);
  return { change: { projects: change.map(({ id, revision, to }) => ({ id, revision, place: to })) }, say: "Order saved." };
}

async function saveFamilies(given) {
  const before = await everyFamily();
  const [problems, add, change, remove] = [{}, [], [], []];
  const taken = before.map((family) => family.slug);
  for (const [i, { id, name, place, remove: gone }] of given.entries()) {
    const family = before.find((family) => family.id === Number(id));
    if (gone) {
      if (family) remove.push(family.id);
      continue;
    }
    if (!name) problems[`families[${i}].name`] = "Give it a name.";
    if (size(name) > 64) problems[`families[${i}].name`] = "Use at most 64 characters.";
    if (place && !/^\d{1,9}$/.test(place)) problems[`families[${i}].place`] = "Enter a whole number.";
    const at = place ? Number(place) : i + 1;
    if (!family) {
      const own = await free(name, taken, "family");
      taken.push(own);
      add.push({ name, slug: own, place: at });
    } else if (family.name !== name || family.place !== at) change.push({ id: family.id, revision: family.revision, name, place: at });
  }
  if (Object.keys(problems).length) return { problems };
  return { add: { families: add }, change: { families: change }, remove: { families: remove }, say: "Families saved.", to: "families" };
}

const size = (s) => [...s].length;
const isDay = (day) => /^\d{4}-\d\d-\d\d$/.test(day ?? "") && !Number.isNaN(Date.parse(day)) && plus(day, 0) === day;
const isWeb = (url) => /^https?:\/\/[^\s/<>"\\]+/i.test(url);

/** An address that nobody has, with a number after it if need be. */
async function free(wanted, taken, other) {
  const base = (await slug(wanted)).slice(0, 240).replace(/^-+|-+$/g, "") || other;
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base}-${n}`;
  return name;
}
const slugsTaken = (all, id) => [...SCREENS, ...all.filter((project) => project.id !== id).map((project) => project.slug)];

/** What someone typed for a repo: an address, an SSH address, or owner/name, which means GitHub. Its forge is "" for a server that this
 * can't read from. */
function parseRepo(typed, forgejo) {
  let s = typed.trim().replace(/\/$/, "");
  const ssh = /^git@([^:]+):(.*)$/.exec(s);
  if (ssh) s = `https://${ssh[1]}/${ssh[2]}`;
  const parts = s.split("/");
  if (parts.length === 2 && !parts[0].includes(".")) s = `https://github.com/${s}`;
  if (!s.includes("://")) s = `https://${s}`;
  const found = /^(https?):\/\/([^/?#\s]+)([^?#\s]*)/i.exec(s);
  if (!found || /\s/.test(s) || !found[2].includes(".") || found[2].includes("@")) return null;
  const [, scheme, at, path] = found;
  const host = at.toLowerCase().replace(/:\d+$/, "");
  const own = /^https?:\/\/([^/:]+)/i.exec(forgejo ?? "")?.[1].toLowerCase();
  const forge = host === "github.com" || host === "www.github.com" ? "github" : host === own ? "forgejo" : "";
  if (!forge) return { forge, repo: "", repo_url: `${scheme.toLowerCase()}://${at}${path}` };
  const names = path.split("/").filter(Boolean).slice(0, 2);
  if (names.length < 2) return null;
  names[1] = names[1].replace(/\.git$/, "");
  if (names.some((name) => !/^[\w.-]+$/.test(name) || name.startsWith(".."))) return null;
  return { forge, repo: names.join("/"), repo_url: `https://${at}/${names.join("/")}` };
}

/** Who else uses a repo, or "". */
function takenBy(all, { forge, repo }, id) {
  const other = repo && all.find((project) => project.id !== id && project.forge === forge && project.repo.toLowerCase() === repo.toLowerCase());
  return other ? `${other.name} already uses that repository.` : "";
}

/** What is wrong with a project as it was filled in, except for its repo. */
function wrongWith(f, all, families, id) {
  const problems = {};
  if (!f.name) problems.name = "Give it a name.";
  for (const key of ["name", "runs_on", "branch"]) if (size(f[key]) > 255) problems[key] = "Use at most 255 characters.";
  if (f.slug && !/^[\w-]+$/.test(f.slug)) problems.slug = "Use only letters, numbers, underscores and hyphens in the address.";
  if (f.slug.length > 255) problems.slug = "Use a shorter address.";
  if (SCREENS.includes(f.slug)) problems.slug = "This address is taken by a screen of the admin.";
  else if (slugsTaken(all, id).includes(f.slug)) problems.slug = "Another project has this address.";
  if (f.family && !families.some((family) => String(family.id) === String(f.family))) problems.family = "Choose one from the list.";
  if (!STATUSES.some((status) => status.value === f.status)) problems.status = "Choose one from the list.";
  if (f.color && !/^#[0-9a-f]{6}$/i.test(f.color)) problems.color = "Use a hex color like #d56b30.";
  if (f.started && !isDay(f.started)) problems.started = "Enter a valid date.";
  if (f.live_url && !isWeb(f.live_url)) problems.live_url = "Enter a valid URL.";
  if (f.stack.length > 20 || f.stack.some((name) => size(name) > 40)) problems.stack = "It can hold up to 20 names of at most 40 characters each.";
  return problems;
}

/** A project's row from what was filled in. */
const rowOf = (f, address) => ({ name: f.name, slug: address, family: f.family ? Number(f.family) : null, status: f.status, description: f.description, color: f.color, started: f.started || null, runs_on: f.runs_on, live_url: f.live_url, branch: f.branch || "main", stack: f.stack });

/** Related goes both ways, so other projects change too. */
async function relatedChanges(id, wanted) {
  const own = id ? await every((after) => rows("related", { where: { project: id }, after })) : [];
  const back = id ? await every((after) => rows("related", { where: { other: id }, after })) : [];
  const me = id ?? "new";
  const add = [];
  for (const other of wanted) {
    if (!own.some((pair) => pair.other === other)) add.push({ project: me, other });
    if (!back.some((pair) => pair.project === other)) add.push({ project: other, other: me });
  }
  return { add, remove: [...own.filter((pair) => !wanted.includes(pair.other)), ...back.filter((pair) => !wanted.includes(pair.project))].map((pair) => pair.id) };
}

/** What a form sends, apart from its lists and its picture. */
const FIELDS = ["name", "slug", "family", "status", "description", "color", "started", "runs_on", "live_url", "branch", "stack", "repo"];

async function save(site, before, fields) {
  const [all, families] = [await everyProject(), await everyFamily()];
  const id = before?.id ?? null;
  const given = { ...Object.fromEntries(FIELDS.map((name) => [name, ""])), ...fields };
  const f = { ...given, stack: given.stack.split(",").map((x) => x.trim()).filter(Boolean) };
  const problems = wrongWith(f, all, families, id);
  // A repo that nobody touched stays as it was, whatever this can read from now.
  const touched = !before || f.repo !== repoOf(before);
  let repo = { forge: "", repo: "", repo_url: "" };
  if (touched && f.repo) {
    repo = parseRepo(f.repo, site.settings.forgejo);
    if (!repo) problems.repo = NOT_A_REPO;
    else if (takenBy(all, repo, id)) problems.repo = takenBy(all, repo, id);
  }
  if (Object.keys(problems).length) return { problems };

  const address = f.slug || (await free(f.name, slugsTaken(all, id), "project"));
  const now = { ...rowOf(f, address), ...(touched && { ...repo, repo_id: sameRepo(before, repo) ? before.repo_id : "" }) };
  if (f.logo) now.logo = "logo";
  else if (f["logo.remove"]) now.logo = null;
  const related = await relatedChanges(id, (f.related ?? []).map(Number).filter((other) => all.some((project) => project.id === other)));
  const collects = touched && before?.public && repo.forge && repo.repo;
  return {
    add: { projects: before ? [] : [{ as: "new", ...now }], related: related.add }, change: { projects: before ? [{ id, revision: before.revision, ...now }] : [] }, remove: { related: related.remove },
    ...(collects && { later: [{ name: "history", key: id }] }), to: address, say: `Saved ${f.name}. It is ${before?.public ? "public" : "private"}.${collects ? ON_ITS_WAY : ""}`,
  };
}

const NOT_A_REPO = "That doesn't look like a repo. Paste its address.";
/** The forge's own id for a repo is learned again from the next push, unless it's the same one. */
const sameRepo = (before, repo) => before && before.forge === repo.forge && before.repo.toLowerCase() === repo.repo.toLowerCase();

/** The logo in a repo, in base64, or null when no file looks like one. The best name wins, then the best type, then the one nearest the
 * top. */
async function findLogo(site, project) {
  const at = api(site, project);
  const { data } = await get(`${at}/git/trees/${encodeURIComponent(project.branch)}?recursive=1`);
  const all = [];
  for (const { type, path, size, sha } of data?.tree ?? []) {
    const steps = (path ?? "").toLowerCase().split("/");
    const [name, kind, ...more] = steps.at(-1).split(".");
    if (type !== "blob" || more.length || !LOGO_NAMES.includes(name) || !LOGO_TYPES.includes(kind) || (Number.isInteger(size) && (size < 1 || size > MOST_LOGO))) continue;
    all.push({ sha, rank: [LOGO_NAMES.indexOf(name), LOGO_TYPES.indexOf(kind), steps.length] });
  }
  if (!all.length) return null;
  const [best] = all.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2]);
  const blob = (await get(`${at}/git/blobs/${encodeURIComponent(best.sha)}`)).data;
  return typeof blob?.content === "string" && blob.content.length < MOST_LOGO * 1.5 ? blob.content : null;
}

/** Starts a private project from its repo: name, description, logo and what it's built with. */
async function fromRepo(site, typed) {
  const wrong = (why) => ({ problems: { repo: why } });
  const all = await everyProject();
  const typedRepo = parseRepo(typed, site.settings.forgejo);
  if (!typedRepo) return wrong(NOT_A_REPO);
  if (!typedRepo.forge) return wrong("This site can only read from GitHub or your Forgejo. Add it by hand instead.");
  if (takenBy(all, typedRepo)) return wrong(takenBy(all, typedRepo));
  let about;
  try {
    about = (await get(api(site, typedRepo))).data ?? {};
  } catch (e) {
    return wrong(e.message);
  }
  // The forge says it as it is written there, and after a rename the new name.
  const repo = parseRepo(`${typedRepo.repo_url.split("/").slice(0, 3).join("/")}/${about.full_name}`, site.settings.forgejo) ?? typedRepo;
  if (takenBy(all, repo)) return wrong(takenBy(all, repo));
  const name = text(about.name) || repo.repo.split("/")[1];
  const [description] = await escape([text(about.description, 1000)]);
  const home = text(about.homepage, 2000) || text(about.website, 2000);
  const branch = text(about.default_branch) || "main";
  const began = (about.created_at ?? "").slice(0, 10);
  const address = await free(name, slugsTaken(all), "project");
  let logo = null;
  try {
    logo = await findLogo(site, { ...repo, branch });
  } catch {
    // Without a logo the rest is still useful.
  }
  const f = { name, status: "active", description, color: "", started: isDay(began) ? began : "", runs_on: "", live_url: isWeb(home) ? home : "", branch, stack: [text(about.language, 40)].filter(Boolean) };
  return {
    files: logo ? [{ as: "logo", base64: logo, alt: `${name} logo` }] : [], add: { projects: [{ ...rowOf(f, address), ...repo, ...(logo && { logo: "logo" }) }] },
    say: `Added ${name}. Only you can see it until you make it public.`, to: address,
  };
}

// --- Material for the writer -----------------------------------------------------------------

/** Commits to write about: those of the week asked for, of the last 7 days, or else the latest ones. */
async function material({ site, about, week }) {
  const worth = async (found, most) => {
    const subjects = found.map((commit) => commit.subject).filter((subject) => !isNoise(subject)).slice(0, most);
    const markdown = await escape(subjects);
    return subjects.map((subject, i) => ({ subject, markdown: `- ${markdown[i]}` }));
  };
  const read = (at, more) => rows("commits", { where: { project: about, at }, limit: 200, ...more });
  if (week) return { label: `Week of ${short(week)}`, lines: isDay(plus(week, 6)) ? await worth(await read({ from: week, to: plus(week, 6) }, { order: "at" }), 200) : [] };
  const lately = await worth(await read({ from: new Date(Date.parse(site.now) - 7 * 86400000).toISOString(), to: site.now }, { order: "at" }), 200);
  if (lately.length) return { label: "The last 7 days", lines: lately };
  return { label: "Latest commits", lines: await worth(await read({ to: site.now }, { order: "-at", limit: 20 }), 10) };
}

// --- Agents ----------------------------------------------------------------------------------
//
// Results name private projects too, and always say that they are private.

const PRIVATE_NOTE = "Private projects must not be named or linked in anything public.";
/** What the tools call fields that the form has other names for. */
const TOOL_NAMES = { branch: "default_branch", started: "started_on" };
const seenBy = (project) => (project.public ? "public" : "private");

async function tool({ site, name, args }) {
  if (name === "list_projects") {
    const [all, families] = [await everyProject(), await everyFamily()];
    const about = all.length ? grouped(await every((after) => posts({ about: all.map((project) => project.id), after })), (post) => post.about) : new Map();
    const found = all.filter((project) => (!args.visibility || seenBy(project) === args.visibility) && (!args.status || project.status === args.status));
    const projects = found.map((project) => ({ id: project.id, slug: project.slug, name: project.name, visibility: seenBy(project), status: project.status, family: familyOf(project, families), forge: project.forge, repo_name: project.repo, posts: about.get(project.id)?.length ?? 0 }));
    return { answer: { message: `${projects.length} project(s). ${PRIVATE_NOTE}`, projects } };
  }
  const [project] = await rows("projects", { where: { slug: args.slug.trim() } });
  if (name === "upsert_project") return upsert(site, args, project ?? null);
  if (!project) return { refuse: `No project with slug ${JSON.stringify(args.slug)}. Use list_projects to find it.` };
  return { answer: { message: `${project.name} is ${seenBy(project)}.`, project: await factsFor(site, project) } };
}

const familyOf = (project, families) => families.find((family) => family.id === project.family)?.slug ?? "";

/** Everything about a project, as the tools say it. */
async function factsFor(site, project) {
  const others = (await every((after) => rows("related", { where: { project: project.id }, after }))).map((pair) => pair.other);
  const { id, slug, name, description, color, runs_on, live_url, repo_url, branch, repo, status, featured, place, started, stack, forge, logo } = project;
  return {
    id, slug, name, description, color, runs_on, live_url, repo_url, default_branch: branch, repo_name: repo, family: familyOf(project, await everyFamily()), status, visibility: seenBy(project), featured,
    sort_order: place, started_on: started, stack, forge, logo: logo ? { id: logo.id, url: site.url + logo.url } : null,
    related: (await everyProject()).filter((other) => others.includes(other.id)).map((other) => ({ slug: other.slug, name: other.name, visibility: seenBy(other) })),
  };
}

async function upsert(site, args, before) {
  const [all, families] = [await everyProject(), await everyFamily()];
  const has = (key) => key in args;
  const words = (key) => (args[key] ?? "").replace(/\r\n?/g, "\n").trim();
  if (!before && !words("name")) return { refuse: "name is required when creating a project." };
  const old = before ?? { status: "active", branch: "main", name: "", description: "", color: "", runs_on: "", live_url: "", started: "", family: null, stack: [], forge: "", repo: "", repo_url: "" };
  const f = { slug: args.slug.trim(), family: old.family, stack: has("stack") ? args.stack.map((x) => x.replaceAll(",", " ").trim()).filter(Boolean) : old.stack };
  for (const key of ["name", "status", "description", "color", "runs_on", "live_url", "branch", "started"]) f[key] = has(TOOL_NAMES[key] ?? key) ? words(TOOL_NAMES[key] ?? key) : (old[key] ?? "");
  if (has("family")) f.family = args.family ? (families.find((family) => family.slug === args.family)?.id ?? -1) : null;
  const problems = wrongWith(f, all, families, before?.id);
  if (problems.family) problems.family = `There is no such family. Use ${families.map((family) => family.slug).join(", ") || "none"}.`;

  const repo = { forge: has("forge") ? args.forge : old.forge, repo: has("repo_name") ? words("repo_name") : old.repo, repo_url: has("repo_url") ? words("repo_url") : old.repo_url };
  if (!repo.forge !== !repo.repo) problems[""] = "Set both the forge and the repository, or neither.";
  if (repo.repo && !/^[^/\s]+\/[^/\s]+$/.test(repo.repo)) problems.repo_name = "It must be owner/name.";
  if (repo.repo_url && !isWeb(repo.repo_url)) problems.repo_url = "Enter a valid URL.";
  if (takenBy(all, repo, before?.id)) problems[""] = takenBy(all, repo, before?.id);
  const others = [];
  for (const slug of args.related ?? []) {
    const other = all.find((project) => project.slug === slug);
    if (!other) return { refuse: `No project with slug ${JSON.stringify(slug)}. Use list_projects to find it.` };
    if (other.id !== before?.id && !others.includes(other.id)) others.push(other.id);
  }
  const wrong = Object.entries(problems).map(([key, why]) => (key ? `${TOOL_NAMES[key] ?? key}: ${why}` : why));
  if (wrong.length) return { refuse: wrong.join(" ") };

  const open = has("is_public") ? args.is_public : (before?.public ?? false);
  const now = { ...rowOf(f, f.slug), ...repo, repo_id: sameRepo(before, repo) ? before.repo_id : "", public: open };
  if (has("featured")) now.featured = args.featured;
  if (has("sort_order")) now.place = args.sort_order;
  if (has("logo")) now.logo = args.logo || null;
  const related = has("related") ? await relatedChanges(before?.id ?? null, others) : { add: [], remove: [] };
  const opens = open && !before?.public;
  // A repo that is new here, or that may be shown from now on, has its history read.
  const collects = open && repo.repo && (opens || !sameRepo(before, repo));
  const answer = {
    add: { projects: before ? [] : [{ as: "new", ...now }], related: related.add }, change: { projects: before ? [{ id: before.id, revision: before.revision, ...now }] : [] }, remove: { related: related.remove },
    ...(before?.public && !open && (await withoutIt(before.id))), ...(collects && { later: [{ name: "history", key: before?.id ?? { $added: "projects" } }] }),
    then: { id: before?.id ?? null, said: `${before ? "Updated" : "Created"} ${f.name}. It is ${open ? "public" : "private"}.${collects ? ON_ITS_WAY : ""}` },
  };
  if (!opens) return answer;
  const was = before ? await factsFor(site, before) : {};
  const changes = Object.fromEntries(Object.keys(args).filter((key) => key !== "slug").map((key) => [key, { from: key === "is_public" ? false : (was[key] ?? null), to: args[key] }]));
  return {
    ...answer, confirm: true, plan: { action: before ? "update" : "create", slug: f.slug, changes },
    say: `This would make ${f.name} PUBLIC: anyone could see its name, description, links, and commit messages, and that its posts belong to it.`,
  };
}

/** What to tell once it is saved. */
async function done({ site, then, added }) {
  return { message: then.said, project: await factsFor(site, await row("projects", then.id ?? added.projects[0])) };
}
