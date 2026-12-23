import { bindings, defineConfig } from "cf/config";

// `cf dev` simulates both bindings locally. A deploy needs a real D1 database id.
export default defineConfig({
	worker: {
		name: "ichor",
		compatibilityDate: "2026-12-01",
		// build/ is written by `artery build`: the JS shim plus build/app.wasm.
		// worker.js adds background work to it.
		entrypoint: "./worker.js",
		triggers: [{ type: "scheduled", schedule: "* * * * *" }],
		env: {
			DB: bindings.d1({ name: "ichor", id: process.env.ICHOR_D1_ID ?? "00000000-0000-4000-8000-000000000000" }),
			FILES: bindings.r2({ name: "ichor-files" }),
			// Comments need this and two secrets, which are set on the Worker and never here:
			// TURNSTILE_SECRET_KEY and AKISMET_API_KEY.
			...(process.env.TURNSTILE_SITE_KEY ? { TURNSTILE_SITE_KEY: bindings.text(process.env.TURNSTILE_SITE_KEY) } : {}),
			// Where your Forgejo is, for projects. Secrets: FORGEJO_TOKEN and GITHUB_TOKEN
			// for private repos and higher limits, FORGEJO_WEBHOOK_SECRET and GITHUB_WEBHOOK_SECRET for /collect/forge.
			...(process.env.FORGEJO_URL ? { FORGEJO_URL: bindings.text(process.env.FORGEJO_URL) } : {}),
			// Your handle on Bluesky, to copy your posts from there. Mastodon and Strava are connected in the admin,
			// which needs the secret CONNECTION_KEY (32 characters or more) to encrypt their tokens with.
			...(process.env.BLUESKY_HANDLE ? { BLUESKY_HANDLE: bindings.text(process.env.BLUESKY_HANDLE) } : {}),
			// How many tools a token can use in a minute over MCP, instead of 60.
			...(process.env.MCP_RATE_LIMIT ? { MCP_RATE_LIMIT: bindings.text(process.env.MCP_RATE_LIMIT) } : {}),
			// Your own app on strava.com/settings/api. Secret: STRAVA_CLIENT_SECRET.
			...(process.env.STRAVA_CLIENT_ID ? { STRAVA_CLIENT_ID: bindings.text(process.env.STRAVA_CLIENT_ID) } : {}),
			// Only for checks: a server on this machine that stands in for every other site.
			...(process.env.ICHOR_PRETEND
				? {
						PRETEND: bindings.text(process.env.ICHOR_PRETEND),
						TURNSTILE_SITE_KEY: bindings.text("site-key"),
						TURNSTILE_SECRET_KEY: bindings.text("turnstile-secret"),
						AKISMET_API_KEY: bindings.text("akismet-key"),
						FORGEJO_URL: bindings.text("https://git.example.com"),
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
