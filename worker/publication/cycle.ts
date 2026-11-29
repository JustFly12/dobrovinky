import { randomUUID } from "node:crypto";
import type { Fence } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import { publicationJob, releaseGapMs } from "../../lib/feed/release-clock";

const leaseMs = 120_000;

export function createPublicationWorker(options: {
  writer: Pick<PublicationWriter, "claim" | "finishClaim" | "releaseDue" | "featureHour">;
  policyVersion: string;
  clock?: () => number;
  owner?: string;
  deliverRefresh?: (fence: Fence) => Promise<{ acknowledged: number; deferred: number; nextRetryAt?: number }>;
}) {
  const { writer, policyVersion, clock = Date.now, owner = randomUUID(), deliverRefresh } = options;

  return {
    async tick() {
      const startedAt = clock();
      const dueAt = Math.floor(startedAt / releaseGapMs) * releaseGapMs;
      const fence = await writer.claim({ job: publicationJob, owner, dueAt, ttlMs: leaseMs });
      if (!fence) return { status: "skipped" as const };
      let released = 0;
      try {
        const feature = await writer.featureHour(fence);
        const release = await writer.releaseDue(fence, policyVersion);
        released = Number(release.status === "released");
        const refresh = deliverRefresh ? await deliverRefresh(fence) : null;
        const releaseReason = release.status === "held" || release.status === "waiting" ? release.reason : undefined;
        const reason = releaseReason ?? (refresh?.deferred ? "refresh-delayed" : undefined);

        const releaseAt = release.status === "waiting" ? release.nextDue ?? startedAt + 1 : undefined;
        const retry = Math.min(releaseAt ?? Infinity, refresh?.nextRetryAt ?? Infinity);
        const retryAt = Number.isFinite(retry) ? Math.max(startedAt + 1, retry) : undefined;
        await writer.finishClaim(fence, reason ? "hold" : "success", released, reason, retryAt);
        return { status: "finished" as const, feature, release, refresh };
      } catch (error) {
        await writer.finishClaim(fence, "failure", released, "publication-tick-failed").catch(() => undefined);
        throw error;
      }
    },
  };
}
