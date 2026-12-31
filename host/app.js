// Runs the module with blood-web's Worker (blood-worker.js, which stays as blood-web has it). All requests share one instance
// of it, and here is what follows from that: when it is time for a new one, and what happens to the others when one crashes.
import { createWorker } from "./blood-worker.js";

/** An instance keeps the memory it once needed, so after so many bytes at once the next requests get a new one. */
const MOST_BYTES = 8_000_000;
/** What a reader who went away had asked for stays behind in it, so after so many of those too. */
const MOST_LEFT = 50;
/** What isn't a state machine yet can ask for a lot, one thing at a time. */
const MOST_STEPS = 3000;

const broken = () => new Response("Internal Server Error\n", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });

let large = 0;

/** For whatever hands the module something: how many bytes that was. */
export function tookIn(bytes) {
	if (bytes > MOST_BYTES) large++;
}

/** The module as a Worker's `fetch`. `create` is only for tests. */
export function appOf(module, create = createWorker) {
	let current = null;
	const instance = (env) => {
		if (!current || current.large !== large || current.open > MOST_LEFT) {
			// Whoever is still in the old one finishes there.
			const envKeys = Object.keys(env).filter((name) => typeof env[name] === "string");
			current = { worker: create(module, { maxSteps: MOST_STEPS, envKeys }), large, open: 0 };
		}
		return current;
	};
	const once = async (request, env, ctx) => {
		const here = instance(env);
		here.open++;
		tookIn(Number(request.headers.get("content-length")) || 0);
		try {
			return await here.worker.fetch(request, env, ctx);
		} catch (error) {
			// It may be what crashed, so nobody new goes in there.
			if (current === here) current = null;
			throw error;
		} finally {
			here.open--;
		}
	};
	return async (request, env, ctx) => {
		try {
			return await once(request, env, ctx);
		} catch (error) {
			// Another request crashed the instance that this one was in. Reading can be done again; what writes may have done so already.
			const bystander = /retired after trap/.test(error?.message);
			if (bystander && (request.method === "GET" || request.method === "HEAD")) {
				try {
					return await once(request, env, ctx);
				} catch (again) {
					error = again;
				}
			}
			console.error(bystander ? "stopped by another request that crashed:" : "the module stopped:", error?.stack ?? error);
			return broken();
		}
	};
}
