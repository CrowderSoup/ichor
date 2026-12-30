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
