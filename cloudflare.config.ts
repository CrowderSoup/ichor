import { bindings, defineConfig, exports } from "cf/config";

// `cf dev` simulates both bindings locally. A deploy needs a real D1 database id. docs/deploy.md has the whole of it.

// Secrets are only named here. Their values go along with `npm run deploy`, from secrets.json.
const secrets = (process.env.ICHOR_SECRETS ?? "").split(/[\s,]+/).filter(Boolean);
// Two sites on one account need two names. The database and the bucket are named after it.
const name = process.env.ICHOR_NAME || "ichor";
const domains = (process.env.ICHOR_DOMAINS ?? "").split(/[\s,]+/).filter(Boolean);
// On a domain there is a second Worker, near the reader (front/), and only what comes through it may be kept.
const front = domains.length > 0 && process.env.ICHOR_FRONT !== "off";

export default defineConfig({
	worker: {
		name,
		compatibilityDate: "2026-12-01",
		// build/ is written by tools/build.mjs: the module and the JavaScript that runs it.
		// worker.js adds background work to it.
		entrypoint: "./worker.js",
		// Without a domain it is only at its workers.dev address, and with one it is only there.
		...(domains.length ? { domains } : {}),
		workersDev: domains.length === 0,
		// Addresses of single versions would stay open next to the domain.
		previewUrls: false,
		// A page asks the database several times, one after the other, so it is made next to it and not next to
		// the reader. Los Angeles is where D1 put the database; ICHOR_PLACEMENT is for one that is elsewhere.
		placement: { region: process.env.ICHOR_PLACEMENT || "gcp:us-west2" },
		...(front ? { exports: { default: exports.worker({ cache: { enabled: true } }) } } : {}),
		triggers: [{ type: "scheduled", schedule: "* * * * *" }],
		env: {
			DB: bindings.d1({ name, id: process.env.ICHOR_D1_ID ?? "00000000-0000-4000-8000-000000000000" }),
			FILES: bindings.r2({ name: `${name}-files` }),
			// Comments need this and two secrets, which are set on the Worker and never here:
			// TURNSTILE_SECRET_KEY and AKISMET_API_KEY.
			...(process.env.TURNSTILE_SITE_KEY ? { TURNSTILE_SITE_KEY: bindings.text(process.env.TURNSTILE_SITE_KEY) } : {}),
			// Where your Forgejo is, for projects. Secrets: FORGEJO_TOKEN and GITHUB_TOKEN
			// for private repos and higher limits, FORGEJO_WEBHOOK_SECRET and GITHUB_WEBHOOK_SECRET for /collect/forge.
			...(process.env.FORGEJO_URL ? { FORGEJO_URL: bindings.text(process.env.FORGEJO_URL) } : {}),
			// Where visitors see that code instead, when the Forgejo mirrors its repos there.
			...(process.env.FORGEJO_MIRROR_URL ? { FORGEJO_MIRROR_URL: bindings.text(process.env.FORGEJO_MIRROR_URL) } : {}),
			// How Bluesky was connected before. Accounts are connected in the admin now, and Mastodon and Strava need the
			// secret CONNECTION_KEY (32 characters or more) to encrypt their tokens with.
			...(process.env.BLUESKY_HANDLE ? { BLUESKY_HANDLE: bindings.text(process.env.BLUESKY_HANDLE) } : {}),
			// How many tools a token can use in a minute over MCP, instead of 60.
			...(process.env.MCP_RATE_LIMIT ? { MCP_RATE_LIMIT: bindings.text(process.env.MCP_RATE_LIMIT) } : {}),
			// Your own app on strava.com/settings/api. Secret: STRAVA_CLIENT_SECRET.
			...(process.env.STRAVA_CLIENT_ID ? { STRAVA_CLIENT_ID: bindings.text(process.env.STRAVA_CLIENT_ID) } : {}),
			...Object.fromEntries(secrets.map((name) => [name, bindings.secret()])),
			// Only for checks: a server on this machine that stands in for every other site.
			...(process.env.ICHOR_PRETEND
				? {
						PRETEND: bindings.text(process.env.ICHOR_PRETEND),
						TURNSTILE_SITE_KEY: bindings.text("site-key"),
						TURNSTILE_SECRET_KEY: bindings.text("turnstile-secret"),
						AKISMET_API_KEY: bindings.text("akismet-key"),
						FORGEJO_URL: bindings.text("https://git.example.com"),
						FORGEJO_MIRROR_URL: bindings.text("https://github.com"),
						FORGEJO_TOKEN: bindings.text("forgejo-token"),
						FORGEJO_WEBHOOK_SECRET: bindings.text("fj-secret"),
						GITHUB_WEBHOOK_SECRET: bindings.text("gh-secret"),
						STRAVA_CLIENT_ID: bindings.text("strava-id"),
						STRAVA_CLIENT_SECRET: bindings.text("strava-secret"),
						CONNECTION_KEY: bindings.text("a-connection-key-only-for-checks"),
					}
				: {}),
		},
	},
});
