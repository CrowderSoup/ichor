// Ichor is written in Blood, and blood-web's Worker runs it. This only connects the two to Cloudflare. Two Workers are made
// of it: one answers the site, and one does the jobs, from a queue and every minute (cloudflare.config.ts).
import module from "./build/app.wasm";
import { createWorker } from "./host/blood-worker.js";

const app = createWorker(module, {
	// The table `jobs` says what there is to do. A message only says: look.
	actions: { wake: (_, { env }) => env.JOBS.send("look").then(() => null) },
	envKeys: [
		"AKISMET_API_KEY", "CONNECTION_KEY", "FORGEJO_MIRROR_URL", "FORGEJO_TOKEN", "FORGEJO_URL", "FORGEJO_WEBHOOK_SECRET", "GITHUB_TOKEN", "GITHUB_WEBHOOK_SECRET",
		"HOME", "ISLANDS", "MCP_RATE_LIMIT", "PRETEND", "STORAGE_AT", "STORAGE_BUCKET", "STORAGE_KEY_ID", "STORAGE_SECRET", "STRAVA_CLIENT_ID", "STRAVA_CLIENT_SECRET", "TURNSTILE_SECRET_KEY", "TURNSTILE_SITE_KEY",
	],
	maxSteps: 1000,
	maxScheduledSteps: 20_000,
});

export default { ...app, queue: (_, env, ctx) => app.scheduled({ cron: "queue", scheduledTime: Date.now() }, env, ctx) };
