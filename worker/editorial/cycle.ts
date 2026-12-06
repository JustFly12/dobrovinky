import { randomUUID } from "node:crypto";
import { needsFullArticle, releasePolicyVersion } from "../../lib/db/editorial-evidence";
import type { Fence, SourceItemState } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import type { ImageStorageConfig } from "../../lib/images/storage";
import { pollIntervalMs, type Dispatch, type FetchClock } from "../../lib/ingestion/fetch";
import { createImageWorker, ImageReviewPaused } from "../images/prepare";
import { createIngestion } from "../ingestion/cycle";
import { createPublicationWorker } from "../publication/cycle";
import { imageVerifier } from "./image";
import { EditorialBudgetPause, editorialRequestIdentity, hash, type EditorialModel } from "./model";
import { assessScreening, rubricVersion, screeningRequest, type ScreeningInput } from "./policy";
import { writeCzechEdition } from "./edition";

type Queued = Awaited<ReturnType<PublicationWriter["listStageItems"]>>[number];
const v2RequestNamespace = "dobrovinky-editorial-v2";

export function createNewsWorker(options: {
  writer: PublicationWriter; model: EditorialModel; storage: ImageStorageConfig;
  clock?: FetchClock; network?: { dispatch: Dispatch; resolve: (host: string) => Promise<string[]> };
  ingestion?: ReturnType<typeof createIngestion>; ownerEvidence?: string[];
  // Private replay callers can supply an operator-vetted fallback index.
  imageIndex?: Parameters<typeof createImageWorker>[0]["index"];
  deliverRefresh?: Parameters<typeof createPublicationWorker>[0]["deliverRefresh"];
}) {
  const { writer, model, clock, network } = options;
  const now = clock?.now ?? Date.now;
  const ingestion = options.ingestion ?? createIngestion({ writer, clock, ...network });
  const publication = createPublicationWorker({ writer, clock: now, policyVersion: releasePolicyVersion, deliverRefresh: options.deliverRefresh });
  const lease = 180_000;
  function change(fence: Fence, item: SourceItemState, result: Parameters<typeof writer.commitStage>[1]["result"]) {
    return writer.commitStage(fence, { itemId: item.id, expectedStage: item.stage, expectedRevision: item.revision,
      inputDigest: item.inputDigest, result });
  }

  async function screen(fence: Fence, item: Queued, stage: "summary" | "full") {
    const context = await writer.editorialContext(item.id);
    const original = stage === "full" ? await writer.getCurrentExtraction(item.id, item.inputDigest) : null;
    if (stage === "full" && !original) throw new Error("Missing current original");
    const input: ScreeningInput = { stage, subjectId: item.id, inputDigest: item.inputDigest,
      publisher: context.publisher, sourceUrl: item.canonicalUrl, language: original?.language ?? item.language,
      headline: original?.headline ?? item.headline, perex: original?.perex ?? item.description ?? item.headline,
      paragraphs: original?.paragraphs, captions: original?.captions, recentHeadlines: context.recent,
      ownerEvidence: options.ownerEvidence };
    const prompt = screeningRequest(input);
    let current: SourceItemState = item;
    const previous = context.reviews.find(r => r.stage === stage);
    const snapshotFlag = "screen-snapshot=" + hash(prompt.input);
    if (previous && (previous.rubricVersion !== rubricVersion || previous.attempt !== 0 ||
        previous.decision !== "hold" || !model.strongerModel ||
        !previous.flags.includes(snapshotFlag))) {
      return change(fence, current, { kind: "hold", reason: "editorial-review-context-changed" });
    }
    if (!previous) {
      // The v2 accounting row can commit before the corresponding review row.
      const legacySubject = v2RequestNamespace + "/" + item.id + "/" + item.inputDigest;
      if (await writer.hasEditorialUsage([
        editorialRequestIdentity(legacySubject, stage, 0).requestId,
        editorialRequestIdentity(legacySubject, stage, 1).requestId,
      ])) {
        return change(fence, current, { kind: "hold", reason: "editorial-legacy-screening-usage" });
      }
    }
    const attempts: Array<0 | 1> = previous ? [1] : [0, 1];
    for (const attempt of attempts) {
      await writer.heartbeat(fence, lease);
      const result = await model.request(fence, { purpose: stage, attempt, item: current, subject: rubricVersion + "/" + item.id + "/" + item.inputDigest, prompt });
      const assessed = assessScreening(input, result.output, { ...result, attempt,
        id: "review-" + hash(JSON.stringify([item.id, stage, item.inputDigest, attempt, result.usageId])) });
      if (assessed.canEscalate) assessed.review.flags.push(snapshotFlag);
      if (stage === "full" && assessed.review.decision === "pass") assessed.review.flags.push("category=" + assessed.category);
      current = await change(fence, current, { kind: stage, review: assessed.review });
      if (current.stage !== item.stage) return current;
      if (!assessed.canEscalate || !model.strongerModel || attempt === 1) {
        return change(fence, current, { kind: "hold", reason: "editorial-uncertain" });
      }
    }
    return current;
  }

  async function prepare(fence: Fence, item: Queued) {
    const { candidate, reviews } = await writer.editorialContext(item.id);
    const summary = reviews.find(r => r.stage === "summary" && (r.decision === "pass" || needsFullArticle(r, candidate.sourceId)));
    const full = reviews.find(r => r.stage === "full" && r.decision === "pass");
    const categoryId = full?.flags.find(flag => flag.startsWith("category="))?.slice(9);
    const original = await writer.getCurrentExtraction(item.id, item.inputDigest);
    if (!original || !summary || !full || !categoryId) throw new Error("Missing editorial evidence");
    const id = "story-" + hash(item.id).slice(0, 32);
    let image = await writer.editorialImage(fence, item, categoryId);
    if (!image) {
      const imageWorker = createImageWorker({ writer, storage: options.storage, clock, network, index: options.imageIndex,
        commitImage: writer.commitEditorialImage, verify: imageVerifier(model, writer, fence, item) });
      const result = await imageWorker.prepareImages(fence, item, categoryId);
      if (result.status !== "verified") return false;
      image = result;
    }
    const draftSubject = (input: string) => v2RequestNamespace + "/" + item.id + "/" + item.inputDigest + "/" + hash(input);
    const edition = await writeCzechEdition({ original, extractionId: original.id,
      extractionDigest: original.extractedDigest, fullReviewId: full.id, id: "cs-edition-v2-" + id },
    { strongerModel: model.strongerModel,
      hasPriorRequest: (purpose, input, attempt) => writer.hasEditorialUsage([editorialRequestIdentity(draftSubject(input), purpose, attempt).requestId]),
      request: async (purpose, prompt, attempt) => {
        await writer.heartbeat(fence, lease);
        return model.request(fence, { purpose, prompt, attempt, item, subject: draftSubject(prompt.input) });
      } });
    await writer.prepareAndSchedule(fence, { id, slug: id, item, categoryId, summaryReviewId: summary.id,
      fullReviewId: full.id, imageId: image.imageId, imageReviewId: image.imageReviewId, tags: full.tags,
      originalId: "original-" + id, edition, policyVersion: releasePolicyVersion });
    return true;
  }

  return { async tick() {
    const started = now();
    const fence = await writer.claim({ job: "news-editorial", owner: randomUUID(), ttlMs: lease,
      dueAt: Math.floor(started / pollIntervalMs) * pollIntervalMs });
    if (!fence) return { status: "coalesced" as const, publication: await publication.tick(), acquired: await ingestion.tick() };
    const counts = { screened: 0, scheduled: 0, held: 0, paused: 0 };
    try {
      // Work from the previous slot first so publisher media gets an origin pacing turn.
      for (const item of await writer.listStageItems("full-passed", now(), 5)) {
        await writer.heartbeat(fence, lease);
        try {
          if (await prepare(fence, item)) counts.scheduled++; else counts.held++;
        } catch (error) {
          if (error instanceof EditorialBudgetPause || error instanceof ImageReviewPaused) { counts.paused++; break; }
          await change(fence, item, { kind: "hold", reason: "editorial-preparation-failed" });
          counts.held++;
        }
      }
      await writer.heartbeat(fence, lease);
      for (const [queue, stage] of [["extracted", "full"], ["prefiltered", "summary"]] as const) {
        for (const item of await writer.listStageItems(queue, now(), 10)) {
          try { await screen(fence, item, stage); counts.screened++; }
          catch (error) {
            if (error instanceof EditorialBudgetPause) { counts.paused++; break; }
            const { item: current } = await writer.editorialContext(item.id);
            if (current.stage === item.stage && current.inputDigest === item.inputDigest) {
              await change(fence, current, { kind: "hold", reason: "editorial-screening-failed" });
            }
            counts.held++;
          }
        }
      }
      await writer.finishClaim(fence, "success", counts.scheduled);
      // Every subsystem has its own durable claim. A slow publisher cannot expire
      // the editorial lease or prevent an already-prepared release.
      const published = await publication.tick();
      return { status: "ran" as const, acquired: await ingestion.tick(), ...counts, publication: published };
    } catch (error) {
      await writer.finishClaim(fence, "failure", counts.scheduled, "news-cycle-interrupted").catch(() => undefined);
      throw error;
    }
  } };
}
