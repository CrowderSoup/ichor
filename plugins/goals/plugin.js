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

/** The card on Today, from what the site shows. */
function today({ shown }) {
  if (!shown.goals.length) return null;
  return { title: "Goals", more: { label: "All", to: "" }, bars: shown.goals.map(({ goal, summary, percent }) => ({ title: goal.title, to: String(goal.id), line: summary, percent })) };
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

// --- The admin -------------------------------------------------------------------------------

const MODES = [
  { value: "linked_posts", label: "Posts you pick", hint: "Hikes, recipes, repairs. You say which ones count, or give them all a tag.", how: "You pick which posts count" },
  { value: "post_kinds", label: "Every post of a kind", hint: "Articles, photos and so on. Each one counts by itself.", how: "Counts your posts by itself" },
  { value: "items", label: "Things you log", hint: "Books, films, concerts. You add each one here.", how: "You log each one" },
  { value: "strava_best", label: "Your best on Strava", hint: "The furthest you've gone, the longest time or the biggest climb. It updates itself.", how: "Your best on Strava, by itself" },
];
const METRICS = [["", "---------"], ["distance", "Distance"], ["moving_time", "Moving time"], ["elevation", "Elevation gain"]].map(([value, label]) => ({ value, label }));
const KINDS = ["article", "note", "photo", "activity", "event", "checkin", "bookmark", "like", "repost", "reply", "rsvp", "release", "digest"];
const SPORTS =
  "AlpineSki BackcountrySki Badminton Canoeing Crossfit EBikeRide Elliptical EMountainBikeRide Golf GravelRide Handcycle HighIntensityIntervalTraining Hike IceSkate InlineSkate Kayaking Kitesurf MountainBikeRide NordicSki Pickleball Pilates Racquetball Ride RockClimbing RollerSki Rowing Run Sail Skateboard Snowboard Snowshoe Soccer Squash StairStepper StandUpPaddling Surfing Swim TableTennis Tennis TrailRun Velomobile VirtualRide VirtualRow VirtualRun Walk WeightTraining Wheelchair Windsurf Workout Yoga".split(" ");

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** `Mar 2` or `Mar 2, 2026`. */
function short(day, withYear) {
  if (!day) return "";
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[month - 1]} ${date}${withYear ? `, ${year}` : ""}`;
}
const plus = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const joined = (...parts) => parts.filter(Boolean).join(" · ");

async function page({ site, path, query }) {
  if (path === "") return list(site, Number(query.year));
  if (path === "new") return editing(site, newGoal(site), [], []);
  const goal = /^[1-9]\d*$/.test(path) ? await row("goals", Number(path)) : null;
  if (!goal) return null;
  const items = await every((after) => rows("items", { where: { goal: goal.id }, order: "-day", after }));
  const picks = await every((after) => rows("picks", { where: { goal: goal.id, counts: true }, after }));
  return editing(site, goal, items, picks);
}

/** The years that goals are for and, with `also`, those that goals between two dates are in. Newest first. */
function yearsOf(goals, also) {
  const years = new Set();
  for (const goal of goals) {
    if (goal.year) years.add(goal.year);
    // More years than anyone lists would be a slip of the keyboard.
    else if (also) for (let y = Number(goal.starts.slice(0, 4)), last = Math.min(Number(goal.ends.slice(0, 4)), y + 50); y <= last; y++) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

/** The year whose goals can start as a copy of the last ones: from November on the next one. */
function yearToStart(site, years) {
  const [now, month] = site.today.split("-").map(Number);
  const year = now + (month >= 11 ? 1 : 0);
  return !years.includes(year) && years.some((y) => y < year) ? year : null;
}

async function list(site, asked) {
  const goals = (await every((after) => rows("goals", { after }))).sort(byPlace);
  const years = yearsOf(goals, true);
  const now = Number(site.today.slice(0, 4));
  const year = years.includes(asked) ? asked : (years.find((y) => y <= now) ?? years.at(-1) ?? now);
  const start = yearToStart(site, yearsOf(goals));
  const cards = [];
  for (const goal of goals) {
    const { from, to } = daysOf(goal);
    if (from.slice(0, 4) <= String(year) && to.slice(0, 4) >= String(year)) cards.push(await card(goal, site));
  }
  return {
    title: cards.length ? `${year} goals` : "Goals",
    intro: year > now ? "They show on your site from January 1." : "They show on your homepage and Now page.",
    chips: years.length > 1 ? years.map((y) => ({ label: String(y), to: `?year=${y}`, on: y === year })) : [],
    chips_label: "Year",
    actions: [...(start ? [{ label: `Start ${start}`, act: "start_year", hint: "Copies your last goals, with nothing counted yet" }] : []), { label: "New goal", to: "new" }],
    cards,
    empty: { title: "No goals yet.", text: "Read 12 books, publish 40 posts, run a half marathon. Some count themselves.", action: { label: "Set one", to: "new" } },
  };
}

async function card(goal, site) {
  const its = await progressOf(goal, site);
  const { from, to } = daysOf(goal);
  const isNow = from <= site.today && site.today <= to;
  let togo = "";
  if (its.is_complete) togo = "Done!";
  else if (isNow && goal.mode !== "strava_best") {
    const days = Math.round((Date.parse(to) - Date.parse(site.today)) / 86400000);
    togo = `${plain(its.target - its.current)} to go, ${days ? `${days} day${days === 1 ? "" : "s"} left` : "last day"}`;
  }
  const might = goal.mode === "linked_posts" && isNow ? await mightCount(goal, its, from, site) : [];
  return {
    id: goal.id, title: goal.title, to: String(goal.id), number: its.current_display, of: goal.mode === "strava_best" ? `${its.target_display} ${its.unit}`.trim() : its.target_display, percent: its.percent,
    line: joined(MODES.find((mode) => mode.value === goal.mode).how, togo, !goal.year && `${short(goal.starts, true)} to ${short(goal.ends, true)}`),
    tag: goal.active ? "" : "not on your site",
    form: goal.mode === "items" ? { act: "log", id: goal.id, button: "Add", fields: [{ name: "title", ask: "Title", most: 512, needed: true }, { name: "creator", ask: "Who made it", most: 255 }] } : null,
    rows: [
      ...might.map((post) => ({
        icon: "?", title: post.name, url: post.url, line: `${short(post.day)} · Does it count?`,
        actions: [{ label: "Count it", act: "count", id: goal.id, fields: { post: post.id, answer: "yes" } }, { label: "No", act: "count", id: goal.id, fields: { post: post.id, answer: "no" } }],
      })),
      ...its.items.slice(0, 3).map((item) => ({ icon: "✓", title: item.title || "Untitled", url: item.url, line: joined(item.creator, short(item.date?.$date), item.detail) })),
    ],
    more: its.items.length > 3 ? { label: `${its.items.length - 3} more`, to: String(goal.id) } : null,
  };
}

/** Posts of the last month that sound like the goal: one for "hikes" gets posts with "hike" in the title or a tag, and hikes from Strava. */
async function mightCount(goal, its, from, site) {
  const word = (goal.unit || goal.title).trim().split(/\s+/).at(-1).toLowerCase().replace(/s$/, "");
  if (word.length < 3) return [];
  const month = plus(site.today, -30);
  const known = new Set((await every((after) => rows("picks", { where: { goal: goal.id }, after }))).map((pick) => pick.post));
  for (const item of its.items) known.add(item.id);
  return (await posts({ like: word, from: from > month ? from : month })).filter((post) => !known.has(post.id)).slice(0, 3);
}

/** "That's 3 of 12." */
const tally = (goal, count) => `That's ${grouped(count, 0)} of ${plain(goal.target)}.`;

// --- The form --------------------------------------------------------------------------------

/** What a target is counted in on the form: miles, km, feet, m or minutes for one from Strava. */
function perUnit(mode, metric, units) {
  if (mode !== "strava_best") return 1;
  if (metric === "moving_time") return 60;
  if (metric === "elevation") return units === "metric" ? 1 : 1 / FEET_PER_METER;
  return units === "metric" ? 1000 : METERS_PER_MILE;
}
const typed = (goal, units) => (goal.target === undefined ? 1 : plain(goal.mode === "strava_best" ? halfToEven((goal.target / perUnit(goal.mode, goal.options.metric, units)) * 100) / 100 : goal.target).replace(/,/g, ""));

function editing(site, goal, items, picks) {
  const metric = site.units === "metric";
  return {
    title: goal.id ? goal.title : "New goal",
    back: { label: "Goals", to: "" },
    form: {
      act: "save", id: goal.id, button: "Save goal",
      sections: [
        { title: "How does it count?", fields: [{ name: "mode", ask: "How does it count?", type: "choice", value: goal.mode, choices: MODES }] },
        {
          fields: [
            { name: "title", ask: "What do you want to do?", value: goal.title, most: 255, needed: true, wide: true },
            { name: "target", ask: "How many", type: "number", value: typed(goal, site.units), needed: true },
            { name: "unit", ask: "Of what", value: goal.unit, most: 32, when: { mode: ["linked_posts", "post_kinds", "items"] } },
            { name: "metric", ask: "Measure", type: "choice", value: goal.options.metric, choices: METRICS, when: { mode: "strava_best" }, hint: `The number is in ${metric ? "km" : "miles"} for distance, minutes for moving time, ${metric ? "meters" : "feet"} for elevation.` },
            { name: "sports", ask: "Activity types", value: goal.options.sports.join(", "), suggestions: SPORTS, when: { mode: "strava_best" }, wide: true, hint: "Strava sport types separated by commas, like Run, TrailRun. Blank means any." },
            { name: "kinds", ask: "Which kinds count", type: "choices", value: goal.options.kinds, choices: KINDS.map((value) => ({ value, label: value === "checkin" ? "check-in" : value })), when: { mode: "post_kinds" } },
            { name: "tag", ask: "Tag", value: goal.tag, most: 64, wide: true, when: { mode: "linked_posts" }, hint: "Live posts with this tag count when they were published in the goal's period." },
            { name: "posts", ask: "Posts you picked", type: "posts", value: picks.map((pick) => pick.post), wide: true, when: { mode: "linked_posts" }, hint: "Post URLs or slugs, one per line. These count whatever their date." },
            { name: "note", ask: "A note about it", type: "long", value: goal.note, wide: true },
          ],
        },
        {
          title: "Logged so far", when: { mode: "items" },
          fields: [{
            name: "items", type: "rows", value: items,
            fields: [{ name: "title", ask: "Title", most: 512 }, { name: "creator", ask: "Who made it", most: 255 }, { name: "day", ask: "Date", type: "day" }, { name: "url", ask: "Link", type: "url" }],
          }],
        },
        {
          title: "When, order and address", folded: true, open: Boolean(goal.starts),
          fields: [
            { name: "year", ask: "Year", type: "number", value: goal.year, hint: "Set a year, or clear it and give both dates." },
            { name: "place", ask: "Order", type: "number", value: goal.place },
            { name: "starts", ask: "Starts on", type: "day", value: goal.starts },
            { name: "ends", ask: "Ends on", type: "day", value: goal.ends },
            { name: "slug", ask: "Short name", value: goal.slug, most: 255 },
          ],
        },
      ],
      beside: [{ name: "active", ask: "Show it on your site", type: "yes/no", value: goal.active }],
      remove: goal.id ? { label: "Delete this goal", act: "delete", id: goal.id } : null,
    },
  };
}

// --- What someone does -----------------------------------------------------------------------

async function act({ site, name, id, fields }) {
  const goal = id ? await row("goals", id) : null;
  if (name === "start_year") return startYear(site);
  if (name === "save" && (goal || !id)) return save(site, goal, fields);
  if (!goal) return null;
  if (name === "log" && goal.mode === "items") {
    const title = fields.title.trim();
    if (!title) return { problems: { title: "Give it a title first." } };
    const done = await total("items", { where: { goal: id } });
    return { add: { items: [{ goal: id, title: title.slice(0, 512), creator: fields.creator.slice(0, 255), day: site.today }] }, say: `Logged. ${tally(goal, done + 1)}` };
  }
  if (name === "count" && goal.mode === "linked_posts" && ["yes", "no"].includes(fields.answer)) {
    const [post] = await posts({ ids: [Number(fields.post)] });
    if (!post) return null;
    const before = await rows("picks", { where: { goal: id, post: post.id } });
    const counts = fields.answer === "yes";
    const said = counts ? `Counted. ${tally(goal, new Set([...(await whatCounts(goal, daysOf(goal))).map((x) => x.id), post.id]).size)}` : "Not counted.";
    return { remove: { picks: before.map((pick) => pick.id) }, add: { picks: [{ goal: id, post: post.id, counts }] }, say: said };
  }
  if (name === "delete") return { remove: { goals: [id] }, say: "Goal deleted.", to: "" };
  return null;
}

/** Copies the last year's goals into a new one, with nothing counted yet. */
async function startYear(site) {
  const goals = await every((after) => rows("goals", { after }));
  const years = yearsOf(goals);
  const year = yearToStart(site, years);
  if (!year) return { problems: { "": "There's no new year to start." } };
  const last = years.find((y) => y < year);
  const taken = goals.map((goal) => goal.slug);
  const add = [];
  for (const { id, revision, ...goal } of goals.filter((goal) => goal.year === last && goal.active)) {
    const name = await free(`${goal.slug.replace(new RegExp(`-${last}$`), "").slice(0, 240)}-${year}`, taken);
    taken.push(name);
    add.push({ ...goal, title: goal.title.replaceAll(String(last), String(year)), slug: name, year });
  }
  const when = year > Number(site.today.slice(0, 4)) ? ` They show on your site from January 1, ${year}.` : "";
  return { add: { goals: add }, say: `Your ${last} goals are ready for ${year}. Change what you like.${when}`, to: `?year=${year}` };
}

/** A name that no other goal has, with a number after it if need be. */
async function free(wanted, taken) {
  const base = (await slug(wanted)).slice(0, 245).replace(/^-+|-+$/g, "") || "goal";
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base}-${n}`;
  return name;
}

const isDay = (day) => /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day)) && plus(day, 0) === day;
const isWhole = (text) => /^-?\d{1,15}$/.test(text);

const size = (text) => [...text].length;
const picksOf = (goal) => (goal ? every((after) => rows("picks", { where: { goal: goal.id }, after })) : []);
const newGoal = (site) => ({ mode: "items", title: "", slug: "", note: "", unit: "", year: Number(site.today.slice(0, 4)), starts: null, ends: null, tag: "", place: 0, active: true, options: { kinds: [], metric: "", sports: [] } });

/** What was filled in, as a goal, or what is wrong with it. */
async function checked(site, before, fields) {
  const problems = {};
  const { title, unit, note, mode, metric, starts, ends } = fields;
  if (!title) problems.title = "Say what you want to do.";
  if (size(title) > 255) problems.title = "Use at most 255 characters.";
  if (size(unit) > 32) problems.unit = "Use at most 32 characters.";
  if (!MODES.some((one) => one.value === mode)) problems.mode = "Choose how it counts.";

  const number = /^\+?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(fields.target) ? Number(fields.target) : NaN;
  if (!(number >= 0.001 && number < 1e9)) problems.target = "Enter a number above zero.";
  if (!METRICS.some((one) => one.value === metric) || (mode === "strava_best" && !metric)) problems.metric = "Pick what to measure.";
  if (fields.kinds.some((kind) => !KINDS.includes(kind))) problems.kinds = "Choose from the list.";
  if (mode === "post_kinds" && !fields.kinds.length) problems.kinds = "Pick at least one kind of post to count.";
  const sports = [];
  for (const given of fields.sports.split(",").map((x) => x.trim()).filter(Boolean)) {
    const found = SPORTS.find((sport) => sport.toLowerCase() === given.toLowerCase());
    if (!found) problems.sports = `${given} isn't a Strava sport type.`;
    else if (!sports.includes(found)) sports.push(found);
  }

  const year = Number(fields.year);
  if (fields.year && !(isWhole(fields.year) && year >= 1970 && year <= 9998)) problems.year = "Enter a four-digit year.";
  if (starts && !isDay(starts)) problems.starts = "Enter a valid date.";
  if (ends && !isDay(ends)) problems.ends = "Enter a valid date.";
  if (fields.year ? starts || ends : !starts || !(ends >= starts)) problems[""] = "Set a year, or a start date and an end date that isn't before it.";
  if (fields.place && !isWhole(fields.place)) problems.place = "Enter a whole number.";

  if (fields.slug && !/^[\w-]+$/.test(fields.slug)) problems.slug = "Use only letters, numbers, underscores and hyphens in the address.";
  if (fields.slug.length > 255) problems.slug = "Use a shorter address.";
  const taken = (await every((after) => rows("goals", { after }))).filter((goal) => goal.id !== before?.id).map((goal) => goal.slug);
  if (taken.includes(fields.slug)) problems.slug = "Another goal has this name.";
  const tag = await slug(fields.tag);
  if ((fields.tag && !tag) || tag.length > 64) problems.tag = "Enter a tag with letters or numbers, up to 64 of them.";

  // The number on the form was rounded. If nobody touched it, the stored one stays.
  const same = before && before.mode === mode && before.options.metric === metric && typed(before, site.units) === fields.target;
  const goal = {
    title, slug: fields.slug || (await free(title, taken)), note, mode, unit, tag, year: fields.year ? year : null, starts: starts || null, ends: ends || null,
    target: same ? before.target : halfToEven(number * perUnit(mode, metric, site.units) * 1000) / 1000,
    options: { kinds: fields.kinds, metric, sports }, place: Number(fields.place || 0), active: Boolean(fields.active),
  };
  return { problems, goal };
}

/** What changes when a goal is saved with these posts picked. Rows that go with a new one call it "new". */
function changesOf(before, goal, picks, picked) {
  const counting = picks.filter((pick) => pick.counts);
  // One that was said not to count, and is picked now, does.
  const added = picked.filter((post) => !counting.some((pick) => pick.post === post));
  return {
    add: { goals: before ? [] : [{ as: "new", ...goal }], picks: added.map((post) => ({ goal: before?.id ?? "new", post, counts: true })) },
    change: { goals: before ? [{ id: before.id, revision: before.revision, ...goal }] : [] },
    remove: { picks: picks.filter((pick) => (pick.counts ? !picked.includes(pick.post) : added.includes(pick.post))).map((pick) => pick.id) },
  };
}

const isWeb = (url) => /^https?:\/\/[^\s/]+/i.test(url);

async function save(site, before, fields) {
  const { problems, goal } = await checked(site, before, fields);
  const logged = fields.items ?? [];
  logged.forEach((item, i) => {
    if (item.remove) return;
    if (!item.title) problems[`items[${i}].title`] = "Give it a title.";
    else if (size(item.title) > 512) problems[`items[${i}].title`] = "Use at most 512 characters.";
    if (item.day && !isDay(item.day)) problems[`items[${i}].day`] = "Enter a valid date.";
    if (item.url && !isWeb(item.url)) problems[`items[${i}].url`] = "Enter a valid URL.";
  });
  if (Object.keys(problems).length) return { problems };

  const changes = changesOf(before, goal, await picksOf(before), fields.posts);
  const items = before ? await every((after) => rows("items", { where: { goal: before.id }, after })) : [];
  const own = ({ title, creator, day, url }) => ({ title, creator, day: day || null, url });
  changes.add.items = logged.filter((item) => !item.id && !item.remove).map((item) => ({ goal: before?.id ?? "new", ...own(item) }));
  const pairs = logged.map((item) => [item, items.find((x) => x.id === Number(item.id))]).filter(([, old]) => old);
  changes.remove.items = pairs.filter(([item]) => item.remove).map(([, old]) => old.id);
  changes.change.items = pairs.filter(([item, old]) => !item.remove && JSON.stringify(own(item)) !== JSON.stringify(own(old))).map(([item, old]) => ({ id: old.id, revision: old.revision, ...own(item) }));
  return { ...changes, say: "Goal saved.", to: before ? String(before.id) : "" };
}

// --- Agents ----------------------------------------------------------------------------------

/** Posts listed for each goal at most. Things logged by hand are all listed: remove_goal_item needs their ids. */
const MOST_COUNTED = 20;
/** What the tools call fields that the form has other names for. */
const TOOL_NAMES = { sports: "activity_types", starts: "starts_on", ends: "ends_on", place: "order" };

async function tool({ site, name, args }) {
  if (name === "list_goals") {
    const goals = (await every((after) => rows("goals", { where: args.include_inactive ? {} : { active: true }, after }))).sort(byPlace);
    const all = [];
    for (const goal of goals) all.push(await facts(goal, site));
    return { answer: { message: `${all.length} goal(s).`, goals: all } };
  }
  if (name === "upsert_goal") return upsert(site, args);

  const [goal] = await rows("goals", { where: { slug: args.goal } });
  if (!goal) return { refuse: `No goal with slug ${JSON.stringify(args.goal)}. list_goals shows them.` };
  if (name === "add_goal_item") {
    const [title, creator, day, url] = ["title", "creator", "date", "url"].map((key) => (args[key] ?? "").trim());
    if (goal.mode !== "items") return { refuse: `Goal ${goal.slug} counts by ${goal.mode}, not by items added by hand.` };
    if (!title) return { refuse: "title must not be empty." };
    if (size(title) > 512) return { refuse: "title must be at most 512 characters." };
    if (size(creator) > 255) return { refuse: "creator must be at most 255 characters." };
    if (day && !isDay(day)) return { refuse: "date must be an ISO date (YYYY-MM-DD)." };
    if (url && !isWeb(url)) return { refuse: "url: Enter a valid URL." };
    return { add: { items: [{ goal: goal.id, title, creator, day: day || null, url }] }, then: { goal: goal.id, said: `Added ${JSON.stringify(title)} to ${goal.title}` } };
  }
  const [item] = await rows("items", { where: { goal: goal.id, id: args.item_id } });
  if (!item) return { refuse: `Goal ${goal.slug} has no item ${args.item_id}. list_goals shows item ids.` };
  const what = `${JSON.stringify(item.title)} from ${goal.title}`;
  return { remove: { items: [item.id] }, say: `This would delete ${what}.`, plan: { action: "delete", item: { id: item.id, title: item.title, creator: item.creator } }, then: { goal: goal.id, said: `Deleted ${what}` } };
}

/** What to tell once it is saved: how far along the goal is now. */
async function done({ site, then, added }) {
  const item = added.items?.[0];
  const goal = await facts(await row("goals", then.goal ?? added.goals[0]), site);
  return item ? { message: `${then.said} (item ${item}).`, item_id: item, goal } : { message: `${then.said}.`, goal };
}

async function facts(goal, site) {
  const { from, to } = daysOf(goal);
  const its = await progressOf(goal, site);
  const listed = goal.mode === "items" ? its.items : its.items.slice(0, MOST_COUNTED);
  return {
    slug: goal.slug, title: goal.title, note: goal.note, mode: goal.mode, from, until: to, is_active: goal.active, current: its.current, target: its.target, unit: its.unit, progress: its.summary,
    percent: Number(grouped(its.raw_percent, 1).replace(/,/g, "")), items_total: its.items.length,
    items: listed.map(({ id, title, url, date, creator, detail }) => ({
      id, title, url: url.startsWith("/") ? site.url + url : url, date: date?.$date ?? null, ...(creator && { creator }), ...(detail && { value: detail }),
    })),
  };
}

async function upsert(site, args) {
  const name = args.slug.trim();
  const has = (key) => key in args;
  const [before] = await rows("goals", { where: { slug: name } });
  const missing = ["title", "mode", "target"].filter((key) => !has(key));
  if (!before && missing.length) return { refuse: `${missing.join(", ")} required when creating a goal.` };
  const dates = has("starts_on") || has("ends_on");
  if (has("year") && dates) return { refuse: "Set year, or starts_on and ends_on, not both." };

  const picks = await picksOf(before);
  const stored = filledIn(before ?? { ...newGoal(site), mode: "", slug: name }, picks.filter((pick) => pick.counts).map((pick) => pick.post), site);
  const fields = { ...stored };
  const words = (key) => (args[key] ?? "").replace(/\r\n?/g, "\n").trim();
  for (const key of ["title", "note", "mode", "unit", "metric", "tag"]) if (has(key)) fields[key] = words(key);
  for (const key of ["kinds", "posts"]) if (has(key)) fields[key] = args[key];
  if (has("activity_types")) fields.sports = args.activity_types.join(", ");
  if (has("order")) fields.place = String(args.order);
  if (has("is_active")) fields.active = args.is_active ? "yes" : "";
  if (has("year")) Object.assign(fields, { year: String(args.year), starts: "", ends: "" });
  if (dates) Object.assign(fields, { year: "", ...(has("starts_on") && { starts: words("starts_on") }), ...(has("ends_on") && { ends: words("ends_on") }) });
  if (has("target")) fields.target = String(args.target);
  else if ((fields.mode !== stored.mode || fields.metric !== stored.metric) && [fields.mode, stored.mode].includes("strava_best")) return { refuse: "Pass target too: its unit changes with mode and metric." };

  const { problems, goal } = await checked(site, before, fields);
  const wrong = Object.entries(problems).map(([key, why]) => (key ? `${TOOL_NAMES[key] ?? key}: ${why}` : why));
  if (wrong.length) return { refuse: wrong.join(" ") };

  const was = before ? asArguments(stored) : null;
  const will = asArguments({ ...fields, tag: goal.tag, sports: goal.options.sports.join(", ") });
  const changed = Object.keys(will).filter((key) => !was || JSON.stringify(was[key]) !== JSON.stringify(will[key]));
  if (!changed.length) return { answer: { message: `Nothing would change. Goal ${name} already matches.`, goal: will } };
  const action = before ? "update" : "create";
  return {
    ...changesOf(before, goal, picks, fields.posts), say: `This would ${action} goal ${name} (${changed.join(", ")}).`, plan: { action, changed, before: was, after: will },
    then: { goal: before?.id, said: `${before ? "Updated" : "Created"} goal ${name}` },
  };
}

/** A goal as the form has it. */
function filledIn(goal, picked, site) {
  const { title, slug, note, unit, mode, tag, starts, ends, year, place, active, options } = goal;
  return { title, slug, note, unit, mode, tag, starts: starts ?? "", ends: ends ?? "", year: String(year ?? ""), place: String(place), active: active ? "yes" : "", target: typed(goal, site.units), kinds: options.kinds, metric: options.metric, sports: options.sports.join(", "), posts: picked };
}

/** What is filled in, as upsert_goal takes it. */
function asArguments({ slug, title, note, mode, target, unit, year, starts, ends, tag, posts, kinds, metric, sports, place, active }) {
  return {
    slug, title, note, mode, target: Number(target), unit, year: year ? Number(year) : null, starts_on: starts || null, ends_on: ends || null, tag: tag || null, posts: { $posts: [...posts].sort((a, b) => a - b) },
    kinds, metric, activity_types: sports ? sports.split(", ") : [], order: Number(place), is_active: Boolean(active),
  };
}
