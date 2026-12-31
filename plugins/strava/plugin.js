// Activities from Strava as posts, with their numbers, photos and track.
//
// Each activity is a job of its own. New ones come from Strava's webhook, from a look once an hour, or from the owner picking them. What
// Strava sends isn't signed, so it only ever makes this ask Strava itself.

const API = "https://www.strava.com/api/v3";
const PER_PAGE = 30;
const DAY = 86400000;
/** Someone who was away for longer picks the older ones. */
const MOST_DAYS = 8;

const isId = (x) => /^\d{1,19}$/.test(String(x));
const words = (x) => (typeof x === "string" ? x : "");
const amount = (x) => (typeof x === "number" ? x : null);
const isTime = (x) => words(x) !== "" && !Number.isNaN(Date.parse(x));
const sportOf = ({ sport_type, type }) => words(sport_type) || words(type);
const one = (id, more) => ({ name: "activity", key: more?.picked ? `${id}-picked` : id, id, ...more });

/** Whose account it is, by what Strava said when they signed in. */
function account({ said }) {
  const { id, username, firstname, lastname, profile } = said.athlete ?? {};
  return { id: isId(id) ? String(id) : "", name: [firstname, lastname].filter(Boolean).join(" ") || username || `Athlete ${id}`, username: username ?? "", photo: profile ?? "" };
}

/** Something happened there. */
function hook({ site, subscription, body }) {
  const ours = subscription && String(body.subscription_id) === subscription && String(body.owner_id) === site.account;
  if (!ours || !site.settings.posts_itself || body.object_type !== "activity" || !isId(body.object_id)) return {};
  if (body.aspect_type === "create") return { later: [one(String(body.object_id), { is_new: true })] };
  return ["update", "delete"].includes(body.aspect_type) ? { later: [one(String(body.object_id))] } : {};
}

const work = ({ site, job, last }) => (job.name === "new" ? lookForNew(site, last) : activity(site, job));

/** Puts what is new since the last look in line, for what the webhook missed. */
async function lookForNew(site, last) {
  if (!site.settings.posts_itself) return null;
  const now = Date.parse(site.now);
  // Strava goes by when they began, and one can take long, or be uploaded later.
  const since = Math.max((last ? Date.parse(last) : now) - DAY, now - MOST_DAYS * DAY);
  const { data } = await get(`${API}/athlete/activities?after=${Math.floor(since / 1000)}&per_page=100`);
  const ids = data.filter((x) => !x.private && isId(x.id)).map((x) => String(x.id));
  const known = new Set((await collected({ source: "strava", ids })).map((x) => x.id));
  return { later: ids.filter((id) => !known.has(id)).map((id) => one(id, { is_new: true })) };
}

// --- An activity -----------------------------------------------------------------------------

/** Makes the post of an activity, or has it follow. */
async function activity(site, { id, is_new, picked }) {
  const [here] = await collected({ source: "strava", ids: [id] });
  const has_post = !!here?.post;
  // Only what is new or picked comes in, and what was deleted here for good doesn't, unless it is picked.
  if (has_post ? is_new || picked : !picked && (!is_new || here)) return null;
  let found;
  try {
    found = (await get(`${API}/activities/${id}`)).data;
  } catch (e) {
    if (!e.missing) throw e;
    return has_post ? { withdraw: [{ source: "strava", id, anyway: true }] } : null;
  }
  // Strava also shows what others did.
  if (String(found.athlete?.id) !== site.account) return null;
  const at = [found.start_date, found.start_date_local].find(isTime) ?? site.now;
  return {
    posts: [
      {
        source: "strava", id, kind: "activity", title: words(found.name), text: words(found.description) || summary(found, site.units), at, url: `https://www.strava.com/activities/${id}`,
        private: found.private === true, picked: picked === true, layers: layersOf(found), pictures: await picturesOf(id), ...(!has_post && { track: await trackOf(id) }),
      },
    ],
  };
}

/** Where it began and ended isn't here on purpose. */
function layersOf(x) {
  const heart = x.has_heartrate === true;
  return {
    activity: { name: words(x.name) || null, sport: sportOf(x) || null, began: isTime(x.start_date) ? x.start_date : null, distance: amount(x.distance), moving: amount(x.moving_time), elapsed: amount(x.elapsed_time), climb: amount(x.total_elevation_gain) },
    strava: { average_speed: amount(x.average_speed), max_speed: amount(x.max_speed), average_heartrate: heart ? amount(x.average_heartrate) : null, max_heartrate: heart ? amount(x.max_heartrate) : null, kudos: amount(x.kudos_count) },
  };
}

async function trackOf(id) {
  try {
    const { data } = await get(`${API}/activities/${id}/streams?keys=latlng,altitude,time&key_by_type=true`);
    return { places: data.latlng?.data ?? [], heights: data.altitude?.data ?? [], seconds: data.time?.data ?? [] };
  } catch (e) {
    // Without one, as from a treadmill, there is nothing there.
    if (e.missing) return { places: [] };
    throw e;
  }
}

async function picturesOf(id) {
  try {
    const { data } = await get(`${API}/activities/${id}/photos?size=2000&photo_sources=true`);
    return data.map(({ unique_id, urls }) => ({ key: unique_id, url: urls?.["2000"] ?? urls?.["1000"] ?? urls?.["600"] ?? Object.values(urls ?? {})[0] })).filter(({ key, url }) => key && url);
  } catch {
    // They come with the next change.
    return [];
  }
}

const VERBS = {
  Run: "Ran", TrailRun: "Ran", Ride: "Rode", GravelRide: "Rode", MountainBikeRide: "Rode", VirtualRide: "Rode", EBikeRide: "Rode", Walk: "Walked", Hike: "Hiked", Swim: "Swam", Rowing: "Rowed", Kayaking: "Kayaked",
  Ski: "Skied", AlpineSki: "Skied", BackcountrySki: "Skied", NordicSki: "Skied", Snowboard: "Snowboarded",
};
const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;

/** Like 42:11, or 1:00:00. */
function clock(seconds) {
  const two = (n) => String(Math.floor(n)).padStart(2, "0");
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${two((seconds % 3600) / 60)}:${two(seconds % 60)}` : `${Math.floor(seconds / 60)}:${two(seconds % 60)}`;
}

/** What a post says when the activity has no description. */
function summary(x, units) {
  const metric = units === "metric";
  const unit = metric ? "km" : "mi";
  const sport = sportOf(x);
  const [far, time, climb] = [(x.distance ?? 0) / (metric ? 1000 : METERS_PER_MILE), Math.floor(x.moving_time ?? 0), x.total_elevation_gain ?? 0];
  let said = VERBS[sport] ?? (sport ? `Did a ${sport}` : "Did an activity");
  if (far > 0) said += ` ${far.toFixed(1)} ${unit}`;
  if (time > 0) said += ` in ${clock(time)}${far > 0 ? ` (${clock(Math.round(time / far))}/${unit} pace)` : ""}`;
  if (climb > 0) said += `, ${Math.round(metric ? climb : climb * FEET_PER_METER)} ${metric ? "m" : "ft"} elevation gain`;
  return `${said}.`;
}

// --- Bringing in older ones ------------------------------------------------------------------

const isDay = (x) => /^\d{4}-\d\d-\d\d$/.test(x ?? "") && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x);

async function page({ site, path, query }) {
  if (path) return null;
  const number = Math.max(1, Math.min(10000, Number.parseInt(query.page, 10) || 1));
  const [after, before] = [query.after, query.before].map((day) => (isDay(day) ? day : ""));
  let address = `${API}/athlete/activities?page=${number}&per_page=${PER_PAGE}`;
  for (const [name, day] of Object.entries({ after, before })) if (day) address += `&${name}=${Date.parse((await moments([`${day}T00:00`]))[0]) / 1000}`;
  const about = {
    title: "Bring in activities", intro: "Tick the ones to post. They keep their own dates.",
    days: [{ name: "after", ask: "After", value: after }, { name: "before", ask: "Before", value: before }],
  };
  let found;
  try {
    found = (await get(address)).data.filter((x) => isId(x.id));
  } catch (e) {
    return { ...about, empty: { title: "Couldn't read from Strava.", text: e.message } };
  }
  const here = new Set((await collected({ source: "strava", ids: found.map((x) => String(x.id)) })).filter((x) => x.post).map((x) => x.id));
  const to = (n) => ({ to: `?page=${n}${after && `&after=${after}`}${before && `&before=${before}`}` });
  return {
    ...about,
    ...(found.length && {
      table: {
        picks: "import", picks_label: "Bring them in", columns: [{ label: "Activity" }, { label: "Kind", wide: true }, { label: "Date" }, { label: "Distance", wide: true }],
        rows: found.map((x) => {
          const is_here = here.has(String(x.id));
          return {
            id: String(x.id), name: words(x.name), pick: !is_here,
            cells: [{ text: words(x.name), ...(is_here && { tag: { label: "here already", good: true } }) }, { text: sportOf(x) || "Activity", mono: true }, { text: words(x.start_date_local).slice(0, 10), mono: true }, { text: distance(x.distance, site.units), mono: true }],
          };
        }),
      },
    }),
    empty: { title: "Nothing in that time.", text: "" },
    turn: { line: `Page ${number}`, ...(number > 1 && { previous: to(number - 1) }), ...(found.length === PER_PAGE && { next: to(number + 1) }) },
  };
}

const distance = (meters, units) => (meters ? (units === "metric" ? `${(meters / 1000).toFixed(1)} km` : `${(meters / METERS_PER_MILE).toFixed(1)} mi`) : "");

function act({ name, fields }) {
  if (name !== "import") return null;
  const ids = (fields.picked ?? []).filter(isId).slice(0, 100);
  return { later: ids.map((id) => one(id, { picked: true })), say: `Bringing in ${ids.length} activit${ids.length === 1 ? "y" : "ies"}.`, to: "" };
}

// --- Agents ----------------------------------------------------------------------------------

async function tool({ site, args }) {
  const found = (await collected({ source: "strava", limit: args.limit ?? 20 })).filter((x) => x.post);
  const time = (at) => at?.replace(".000+", "+") ?? null;
  const activities = found.map(({ id, post, about }) => ({
    strava_activity_id: id, imported_at: time(about.came), has_post: true, post_id: post, post_url: site.url + about.url, post_status: about.status, post_kind: about.kind, post_title: about.title, published: time(about.at),
  }));
  const connected = !!site.account;
  return {
    answer: {
      message: `${activities.length} imported Strava ${activities.length === 1 ? "activity" : "activities"}. Each already has a post. Strava is ${connected ? "" : "not "}connected.`, connected, activities,
    },
  };
}
