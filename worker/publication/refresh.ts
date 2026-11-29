import { createRefreshRequest, validateRefreshEndpoint } from "../../lib/feed/refresh";
import type { Fence } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";

const baseRetryMs = 15_000;
const maxRetryMs = 3_600_000;
const timeoutMs = 8_000;
const batchLimit = 5;

export function createRefreshDelivery(options: {
  writer: Pick<PublicationWriter, "listDueRefresh" | "nextRefreshAt" | "finishRefresh">;
  endpoint: string;
  key: Uint8Array;
  clock?: () => number;
  send?: (request: Request) => Promise<Response>;
}) {
  const { writer, clock = Date.now, send = fetch } = options;
  const endpoint = validateRefreshEndpoint(options.endpoint);
  const key = Buffer.from(options.key);
  if (key.byteLength < 32) throw new Error("A dedicated refresh signing key is required");

  return async function deliverRefresh(fence: Fence) {
    const result = { acknowledged: 0, deferred: 0 };
    const attempted = new Set<string>();
    for (let index = 0; index < batchLimit; index++) {
      // Read under the live fence before each dispatch. At worst an in-flight signal
      // overlaps lease expiry; duplicate authenticated signals are safe.
      const due = await writer.listDueRefresh(fence, batchLimit);
      const event = due.find(change => !attempted.has(change.id));
      if (!event) break;
      attempted.add(event.id);
      const request = createRefreshRequest(endpoint, event, key, clock(), AbortSignal.timeout(timeoutMs));
      let acknowledged = false;
      try {
        const response = await send(request);
        acknowledged = response.ok;
        if (response.body) void response.body.cancel().catch(() => undefined);
      } catch {
        // The receiver may have applied invalidation before the reply was lost.
      }
      const delay = Math.min(maxRetryMs, baseRetryMs * 2 ** Math.min(event.attempts, 8));
      await writer.finishRefresh(fence, event.id, event.attempts, acknowledged ? undefined : clock() + delay);
      if (acknowledged) result.acknowledged++;
      else result.deferred++;
    }
    const nextRetryAt = await writer.nextRefreshAt(fence);
    return nextRetryAt === null ? result : { ...result, nextRetryAt };
  };
}
