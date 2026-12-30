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
  return { project_cards: cards, project_totals: list.project_totals, live_commit: newest ? { ...commitOf(newest), project: projects.get(newest.project) } : null, pages };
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
    /^merge (pull request|branch|branches|tag|commit|remote-tracking branch)(?![\p{L}\p{N}_])/u.test(s) ||
    /^merge \S+ into \S/.test(s) ||
    /^(fixup|squash|amend)!/.test(s) ||
    /^wip[.!]*$/.test(s) ||
    /^(chore|build|fix)\((deps|deps-dev)\)!?:/.test(s) ||
    // Perhaps after "chore(x): ".
    /^([\p{L}\p{N}_]+(\([^)]*\))?!?: )?bump \S+ from \S+ to \S/u.test(s)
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
      const posts = made.map(({ v, ...post }) => ({ ...post, facts: releaseOf({ ...v, post: null }) }));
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
