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
			// Lets a test's own server on localhost be reached. Never set it on a real site.
			...(process.env.ICHOR_ALLOW_LOCAL ? { ALLOW_LOCAL: bindings.text(process.env.ICHOR_ALLOW_LOCAL) } : {}),
		},
	},
});
