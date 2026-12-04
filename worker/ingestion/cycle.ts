import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Fence, SourceItemState, StageCommitInput } from "../../lib/db/types";
import { computeExtractionDigest, type PublicationWriter } from "../../lib/db/writer";
import { extractArticle } from "../../lib/ingestion/article";
import { classifyFailure, pollSource, scopeFor, sha256 } from "../../lib/ingestion/discovery";
import { createSafeFetch, pollIntervalMs } from "../../lib/ingestion/fetch";
import type { Dispatch, FetchClock } from "../../lib/ingestion/fetch";
import { FetchError, permitted } from "../../lib/ingestion/network-policy";
import { createRedditPoller } from "../../lib/ingestion/reddit";
import type { RedditOAuthConfig } from "../../lib/ingestion/reddit-policy";
import { articleFetchScope, articleRouteFor, imageFetchScope, isRedditOAuthSource, normalizeArticleUrl, pilots, redditOAuthSource, sourcePilot,
  unavailableReddit, uploadedLinkSource } from "../../lib/ingestion/sources";
import { importUploadedLinkInbox } from "./uploaded-links";

const clockDefault: FetchClock = { now: Date.now, sleep: ms => sleep(ms) };
const leaseMs = 60_000;
type Source = NonNullable<Awaited<ReturnType<PublicationWriter["getEnabledDiscoverySource"]>>>;
type Queued = Awaited<ReturnType<PublicationWriter["listStageItems"]>>[number];

export async function seedSources(writer: PublicationWriter) {
  for (const { source, publisher } of pilots) {
    await writer.putPublisher(publisher);
    await writer.putSource(source);
  }
  await writer.putSource(unavailableReddit);
  await writer.putSource(redditOAuthSource);
  await writer.putSource(uploadedLinkSource);
}

export function createIngestion(options: {
  writer: PublicationWriter;
  clock?: FetchClock;
  dispatch?: Dispatch;
  resolve?: (hostname: string) => Promise<string[]>;
  timeoutMs?: number;
  owner?: string;
  redditOAuth?: RedditOAuthConfig;
  uploadedLinkInbox?: string;
}) {
  const { writer, clock = clockDefault, owner = randomUUID(), dispatch, resolve, timeoutMs } = options;
  const pollReddit = createRedditPoller(options.redditOAuth, clock.now);

  async function article(
    fence: Fence, item: Queued, source: Source, fetch: ReturnType<typeof createSafeFetch>,
  ): Promise<"extracted" | "held" | "skipped"> {
    const commit = (result: StageCommitInput["result"]) => writer.commitStage(fence, {
      itemId: item.id, expectedStage: item.stage, expectedRevision: item.revision, inputDigest: item.inputDigest, result,
    });
    const route = articleRouteFor(source, item.publisherId, item.canonicalUrl, item.publisherDomain);
    const url = route && normalizeArticleUrl(item.canonicalUrl, route);
    if (!route || !url || item.language !== route.publisher.language) {
      await commit({ kind: "hold", reason: "article-route" });
      return "held";
    }
    const preferred = await writer.preferredExtraction(item.clusterId);
    if (preferred?.stage === "ready" && preferred.id !== item.id) {
      await commit({ kind: "hold", reason: "cluster-already-selected" });
      return "held";
    }
    if (preferred?.id !== item.id) return "skipped";
    if ((await writer.getIngestionOrigin(url.origin)).retryAt > clock.now()) return "skipped";

    const recover = async (prior: { id: string; status: string }) => {
      if (prior.status === "reserved") {
        try {
          await writer.finishArticleFetch(fence, prior.id, { kind: "unknown", reason: "article-fetch-interrupted" });
        } catch {
          // The reservation belonged to an older item revision or adapter. Hold this input as well.
          await commit({ kind: "hold", reason: "article-fetch-interrupted" });
        }
      } else {
        await commit({ kind: "hold", reason: "article-fetch-consumed" });
      }
      return "held" as const;
    };
    const previous = await writer.getArticleFetchAttempt(item.id);
    if (previous) return recover(previous);

    let attemptId: string | undefined;
    let response;
    try {
      response = await fetch(url.href, "article", articleFetchScope(route, scopeFor(source), url), undefined, async () => {
        const reservation = await writer.reserveArticleFetch(fence, item, source.revision);
        if (!reservation.created) throw new FetchError("article-fetch-consumed");
        attemptId = reservation.id;
      });
    } catch (error) {
      const reason = error instanceof FetchError ? error.reason : "article-fetch-error";
      if (!attemptId) {
        if (reason === "origin-backoff") return "skipped";
        if (error instanceof FetchError && reason === "origin-delay" && error.retryAt !== undefined) {
          await commit({ kind: "defer-extraction", nextEligibleAt: Math.max(clock.now() + 1, error.retryAt) });
          return "skipped";
        }
        if (reason === "article-fetch-consumed") {
          const concurrent = await writer.getArticleFetchAttempt(item.id);
          if (concurrent) return recover(concurrent);
        }
        await commit({ kind: "hold", reason });
      } else {
        await writer.finishArticleFetch(fence, attemptId, { kind: reason === "timeout" || reason === "transport" ? "unknown" : "failed", reason });
      }
      return "held";
    }
    if (!attemptId) throw new Error("Article dispatch missing a durable attempt");

    const bodyDigest = sha256(response.body);
    await writer.finishArticleFetch(fence, attemptId, { kind: "received", bodyDigest });
    let result: ReturnType<typeof extractArticle>;
    try { result = extractArticle(response.body, response.url, route, { publishedAt: item.publishedAt ?? undefined }); }
    catch { result = { kind: "hold", reason: "article-extractor-error" }; }
    if (result.kind === "hold") {
      await commit({ kind: "hold", reason: result.reason });
      return "held";
    }
    const figures = result.original.figures.map(figure => {
      if (!figure.url || permitted(new URL(figure.url), imageFetchScope(route, scopeFor(source), figure.url))) return figure;
      return { ...figure, url: undefined };
    }).filter(figure => figure.url || figure.caption);
    const extraction = { ...result.original, figures, id: "extraction-" + attemptId, fetchAttemptId: attemptId,
      adapterVersion: source.adapterVersion, bodyDigest, outcome: "clean" as const };
    await commit({ kind: "extraction", extraction: { ...extraction, extractedDigest: computeExtractionDigest(extraction) } });
    return "extracted";
  }

  return {
    async tick() {
      const now = clock.now();
      const dueSlot = Math.floor(now / pollIntervalMs) * pollIntervalMs;
      const fence = await writer.claim({ job: "ingestion", owner, ttlMs: leaseMs, dueAt: dueSlot });
      if (!fence) return { status: "coalesced" as const };

      // The durable lease spans the complete tick. Operations are sequenced so every dispatch
      // has the current source revision and, for articles, an accepted item revision.
      let authority: {
        sourceId: string; revision: number; publisherId?: string; item?: SourceItemState; requestStarted?: boolean;
      } | undefined;
      const fetch = createSafeFetch({
        clock, dispatch, resolve, timeoutMs, journal: {
          read: writer.getIngestionOrigin,
          readRobots: writer.getLatestIngestionRobots,
          cacheRobots: (origin, text) => writer.cacheIngestionRobots(fence, origin, text),
          start: async (origin, delay) => {
            const current = authority;
            if (!current) throw new Error("No ingestion request authority");
            await writer.heartbeat(fence, leaseMs);
            const nextEligibleAt = await writer.beginIngestionRequest(fence, origin, delay, current);
            if (nextEligibleAt === null) current.requestStarted = true;
            return nextEligibleAt;
          },
          finish: (origin, retryAt) => writer.finishIngestionRequest(fence, origin, retryAt),
        },
      });

      const counts = { polled: 0, pollFailures: 0, extracted: 0, held: 0, itemErrors: 0 };
      const hasArticleCapacity = () => counts.extracted + counts.held + counts.itemErrors < 40;
      const visited = new Set<string>();
      const runArticle = async (item: Queued) => {
        visited.add(item.id);
        await writer.heartbeat(fence, leaseMs);
        const source = await writer.getEnabledDiscoverySource(item.sourceId);
        if (!source) return false;
        const request = { sourceId: source.id, revision: source.revision, publisherId: item.publisherId, item, requestStarted: false };
        authority = request;
        try {
          const outcome = await article(fence, item, source, fetch);
          if (outcome !== "skipped") counts[outcome]++;
        } catch {
          await writer.heartbeat(fence, leaseMs);
          counts.itemErrors++;
        }
        return request.requestStarted;
      };

      try {
        const dueSources = await writer.listDueSources(now);
        // A queued article deferred by pacing can take one early turn per origin. A due
        // feed already deferred by pacing gets the next turn. A skipped contender that
        // left the durable request clock untouched leaves the early turn available.
        const earlyOrigins = new Set(dueSources.filter(source => source.pacingDeferred).map(source => new URL(source.url).origin));
        for (const item of await writer.listExtractionCandidates(now, "early")) {
          if (!hasArticleCapacity()) break;
          const origin = new URL(item.canonicalUrl).origin;
          if (earlyOrigins.has(origin)) continue;
          if (await runArticle(item)) earlyOrigins.add(origin);
        }

        for (const source of dueSources) {
          await writer.heartbeat(fence, leaseMs);
          const publisherId = sourcePilot(source)?.publisher.id;
          if (publisherId && !await writer.isEnabledPublisher(publisherId)) continue;
          authority = { sourceId: source.id, revision: source.revision, publisherId };
          const check = { sourceId: source.id, expectedWatermark: source.poll.watermark, expectedSourceRevision: source.revision };
          try {
            const at = clock.now();
            const reddit = isRedditOAuthSource(source);
            if (reddit) {
              const { retryAt } = await writer.getIngestionOrigin(new URL(source.url).origin);
              if (retryAt > at) throw new FetchError("origin-backoff", retryAt);
            }
            const result = reddit ? await pollReddit(source, fetch, at)
              : await pollSource(source, fetch, await writer.findRecentClusters(at, 1000), at);
            await writer.commitPoll(fence, { ...check, nextDueAt: dueSlot + source.periodMs, result });
            counts.polled++;
          } catch (error) {
            const at = clock.now();
            const pacedAt = error instanceof FetchError && error.reason === "origin-delay" ? error.retryAt : undefined;
            const failure = classifyFailure(error, at, source.poll.failures);
            try {
              await writer.commitPoll(fence, pacedAt !== undefined ? {
                ...check, nextDueAt: Math.max(at + 1, pacedAt), result: { kind: "pacing-deferred" },
              } : {
                ...check, nextDueAt: failure.nextDueAt, result: { kind: "failure", reason: failure.reason },
              });
            } catch {
              // A config/withdrawal race cannot persist an old poll result. Expired authority
              // must terminate the cycle rather than attempting more sources.
              await writer.heartbeat(fence, leaseMs);
            }
            if (pacedAt === undefined) counts.pollFailures++;
          }
        }

        const uploads = options.uploadedLinkInbox
          ? await importUploadedLinkInbox(options.uploadedLinkInbox, writer, fence, () => writer.heartbeat(fence, leaseMs))
          : undefined;
        for (const item of await writer.listExtractionCandidates(clock.now(), "late")) {
          if (!hasArticleCapacity()) break;
          if (!visited.has(item.id)) await runArticle(item);
        }
        const failure = counts.pollFailures + counts.itemErrors + (uploads?.errors ?? 0);
        await writer.finishClaim(fence, failure ? "failure" : "success",
          counts.polled + counts.extracted + counts.held + (uploads?.imported ?? 0),
          failure ? "ingestion-work-failed" : undefined);
        return { status: "ran" as const, ...counts, ...(uploads && { uploads }) };
      } catch (error) {
        try { await writer.finishClaim(fence, "failure", 0, "ingestion-cycle-failed"); }
        catch { /* Expiry or a replacement fence invalidates completion authority. */ }
        throw error;
      }
    },
  };
}
