import { writeFile } from "node:fs/promises";

/**
 * File touched after every probe run, whatever its outcome.
 *
 * The worker has no HTTP server, so the Kubernetes liveness probe cannot use a
 * route: it checks the freshness of this file instead. A frozen event loop or
 * a scheduler that stopped producing results stops touching it, and the pod is
 * restarted. A database outage does not: probes still return `unavailable`,
 * which is reported, not restarted.
 */
export const HEARTBEAT_PATH = "/tmp/healthcheck-heartbeat";

export function touchHeartbeat(path: string = HEARTBEAT_PATH): void {
	void writeFile(path, String(Date.now())).catch(() => {
		// A read-only /tmp must not take the worker down; liveness then simply
		// cannot vouch for it, which is the safe failure for a probe.
	});
}
