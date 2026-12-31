import { defineWranglerConfig } from "wrangler/experimental-config";

// Cloudflare serves what tools/build.mjs puts here by itself, without asking the Worker.
export default defineWranglerConfig({ assetsDirectory: "build/public" });
