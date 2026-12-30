// How far along the owner's goals are.
//
// Posts and activities count while the public can see their post. Things you log, and posts picked one by one, count whatever
// their date: adding them to the goal is what makes them count.

const METERS_PER_MILE = 1609.34;
const FEET_PER_METER = 3.28084;

/** What themes get: the goals that have begun, and among goals for a year only the newest year's. */
async function show({ site }) {
  const year = Number(site.today.slice(0, 4));
  const goals = (await rows("goals", { where: { active: true } })).filter((goal) => (goal.year ? goal.year <= year : goal.starts <= site.today));
  const newest = Math.max(...goals.map((goal) => goal.year ?? 0));
  const out = [];
  for (const goal of goals.sort(byPlace)) if (!goal.year || goal.year === newest) out.push(await progressOf(goal, site));
  return { goals: out };
}

function byPlace(a, b) {
  const [x, y] = [a.title.toLowerCase(), b.title.toLowerCase()];
  return a.place - b.place || (x < y ? -1 : x > y ? 1 : a.id - b.id);
}

/** A goal's first and last day. */
function daysOf(goal) {
  const year = String(goal.year).padStart(4, "0");
  return goal.year ? { from: `${year}-01-01`, to: `${year}-12-31` } : { from: goal.starts, to: goal.ends };
}

async function progressOf(goal, site) {
  const days = daysOf(goal);
  const about = {
    id: goal.id, pk: goal.id, title: goal.title, __str__: goal.title, slug: goal.slug, note: goal.note, mode: goal.mode, target: goal.target, unit: goal.unit,
    year: goal.year, is_active: goal.active, starts_on: date(goal.starts), ends_on: date(goal.ends), metric: goal.options.metric, start: date(days.from), end: date(days.to),
  };
  return { goal: about, ...(goal.mode === "strava_best" ? await best(goal, days, site) : counted(goal, await whatCounts(goal, days))) };
}

// --- Goals that count ------------------------------------------------------------------------

/** Everything that counts, newest first. */
async function whatCounts(goal, days) {
  if (goal.mode === "items") {
    const items = await every((after) => rows("items", { where: { goal: goal.id }, order: "-day", after }));
    return items.map(({ id, title, url, day, creator }) => ({ id, title, url, date: date(day), creator, detail: "" }));
  }
  let found;
  if (goal.mode === "post_kinds") found = await every((after) => posts({ kinds: goal.options.kinds, ...days, after }));
  else {
    const ids = (await every((after) => rows("picks", { where: { goal: goal.id, counts: true }, after }))).map((pick) => pick.post);
    const picked = await every((after) => posts({ ids, after }));
    const tagged = goal.tag ? await every((after) => posts({ tag: goal.tag, ...days, after })) : [];
    const both = new Map([...picked, ...tagged].map((post) => [post.id, post]));
    found = [...both.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
  }
  return found.map(({ id, title, url, day }) => ({ id, title, url, date: date(day), creator: "", detail: "" }));
}

/** All of a list that comes in parts. */
async function every(ask) {
  const all = [];
  for (let part = await ask(); part.length; part = await ask(part.at(-1))) all.push(...part);
  return all;
}

function counted(goal, items) {
  return { ...progress(items.length, goal.target, goal.unit, grouped(items.length, 0), plain(goal.target)), items };
}

function progress(current, target, unit, shown, wanted, percent = (current * 100) / target) {
  return {
    current, target, unit, current_display: shown, target_display: wanted, summary: `${shown} / ${wanted} ${unit}`.trim(),
    // Rounded down, so 100 means reached.
    raw_percent: percent, percent: Math.min(100, Math.floor(percent)), is_complete: percent >= 100,
  };
}

// --- The best on Strava ----------------------------------------------------------------------

/** What is measured: which of an activity's numbers, how it is written, and the unit. */
const MEASURES = {
  distance: (metric) => ({ order: "-distance", of: (a) => a.distance, value: (x) => (metric ? x / 1000 : x / METERS_PER_MILE), places: 1, unit: metric ? "km" : "mi" }),
  elevation: (metric) => ({ order: "-climb", of: (a) => a.climb, value: (x) => (metric ? x : x * FEET_PER_METER), places: 0, unit: metric ? "m" : "ft" }),
  // A time says its own unit: h:mm:ss. As a number it is minutes.
  moving_time: () => ({ order: "-time", of: (a) => a.time, value: (x) => x / 60, unit: "" }),
};

async function best(goal, days, site) {
  const measure = (MEASURES[goal.options.metric] ?? MEASURES.distance)(site.units === "metric");
  const written = (x) => (measure.unit ? grouped(measure.value(x), measure.places) : clock(x));
  const number = (x) => halfToEven(measure.value(x) * 100) / 100;
  const sports = goal.options.sports.length ? goal.options.sports : undefined;
  const [top] = await activities({ sports, ...days, order: measure.order, limit: 1 });
  const value = top ? measure.of(top) : 0;
  const items = top ? [{ id: top.post, title: top.title, url: top.url, date: date(top.day), creator: "", value, detail: `${written(value)} ${measure.unit}`.trim() }] : [];
  return { ...progress(number(value), number(goal.target), measure.unit, written(value), written(goal.target), (value * 100) / goal.target), items };
}

// --- Numbers as text -------------------------------------------------------------------------

/** The rest of the site rounds a half to the even side, so the same run says the same here. */
function halfToEven(x) {
  const down = Math.floor(x);
  return x - down === 0.5 ? down + (down % 2) : Math.round(x);
}

/** `1234.5` as `1,234.5`. */
function grouped(x, places) {
  // Only then is it exactly a half: 0.25 is, and 0.15 is a little less than it says.
  const isHalf = (x * 2 ** (places + 1)) % 2 === 1;
  const [whole, rest] = (isHalf ? halfToEven(x * 10 ** places) / 10 ** places : x).toFixed(places).split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (rest ? `.${rest}` : "");
}

/** A number as it is typed: 40, 2.5 or 1,200. */
const plain = (x) => grouped(x, 3).replace(/\.?0+$/, "");

function clock(seconds) {
  const two = (x) => String(Math.floor(x)).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${two((seconds % 3600) / 60)}:${two(seconds % 60)}`;
}
