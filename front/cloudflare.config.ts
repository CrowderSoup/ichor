import { bindings, defineConfig, triggers } from "cf/config";

// The Worker in front of a site on its own domain. `npm run deploy` puts it online after the site itself, with
// the same deploy.env. A route goes before a domain, so the site keeps its own and answers there again without this.
const site = process.env.ICHOR_NAME || "ichor";
const domains = (process.env.ICHOR_DOMAINS ?? "").split(/[\s,]+/).filter(Boolean);

export default defineConfig({
	worker: {
		name: `${site}-front`,
		compatibilityDate: "2026-12-01",
		entrypoint: "./worker.js",
		workersDev: false,
		previewUrls: false,
		// No placement: near the reader is the point of it.
		triggers: domains.map((domain) => triggers.fetch({ pattern: `${domain}/*` })),
		env: {
			SITE: bindings.worker({ worker: site }),
			VISITS: bindings.worker({ worker: site, exportName: "Visits" }),
		},
	},
});
