import { randomUUID } from "node:crypto";
import type { Fence } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import { releaseGapMs } from "../../lib/feed/release-clock";

const leaseMs = 120_000;

export function createPublicationWorker(options: {
  writer: Pick<PublicationWriter, "claim" | "finishClaim" | "releaseDue" | "featureHour">;
  policyVersion: string;
  clock?: () => number;
  owner?: string;
  deliverRefresh?: (fence: Fence) => Promise<{ acknowledged: number; deferred: number }>;
}) {
  const { writer, policyVersion, clock = Date.now, owner = randomUUID(), deliverRefresh } = options;

  return {
    async tick() {
      const dueAt = Math.floor(clock() / releaseGapMs) * releaseGapMs;
      const fence = await writer.claim({ job: "publication", owner, dueAt, ttlMs: leaseMs });
      if (!fence) return { status: "skipped" as const };
      try {
        const feature = await writer.featureHour(fence);
        const release = await writer.releaseDue(fence, policyVersion);
        const refresh = deliverRefresh ? await deliverRefresh(fence) : null;
        const reason = refresh?.deferred ? "refresh-delayed" :
          release.status === "held" || release.status === "waiting" ? release.reason : undefined;
        await writer.finishClaim(fence, reason ? "hold" : "success", Number(release.status === "released"), reason);
        return { status: "finished" as const, feature, release, refresh };
      } catch (error) {
        await writer.finishClaim(fence, "failure", 0, "publication-tick-failed").catch(() => undefined);
        throw error;
      }
    },
  };
}
