import { bindings, defineConfig } from "cf/config";

// `cf dev` simulates both bindings locally. A deploy needs a real D1 database id.
export default defineConfig({
	worker: {
		name: "ichor",
		compatibilityDate: "2026-12-01",
		// Written by `artery build`: the JS shim plus build/app.wasm.
		entrypoint: "./build/worker.js",
		env: {
			DB: bindings.d1({ name: "ichor", id: process.env.ICHOR_D1_ID ?? "00000000-0000-4000-8000-000000000000" }),
			FILES: bindings.r2({ name: "ichor-files" }),
		},
	},
});
