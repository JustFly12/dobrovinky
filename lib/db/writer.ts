import type { JokePage } from "../jokes/adapters";
import { randomBytes } from "node:crypto";
import { featureHourMs, publicationJob } from "../feed/release-clock";
import { connect } from "./connection";
import type { Session } from "./connection";
import * as accounting from "./accounting";
import type { ObjectSettlement } from "./accounting";
import * as discovery from "./discovery";
import { hasDueRelease, releaseDue } from "./release";
import * as publication from "./publication";
import * as jokes from "./jokes";
import { assertFence, DbError, emitChange, expectChange, first, integer, nonempty, num, optionalNum, optionalStr, parse, siteState, str } from "./store";
import type {
  ArticleFetchReceipt, ArticlePreparation, BuildJokePoolInput, CategoryInput, ClaimInput, DatabaseTarget, Fence, HoldArticleInput, ImageCommitInput, ItemStage, JokeInput, JokePoolInput, ObservedJokeInput,
  ObjectOperation, PollCommitInput, PublicChange, PublisherInput, QuotaObservation, ReleaseInput, RestoreInputs, ReviewInput,
  ScheduleInput, SourceInput, SourceItemInput, SourceItemState, StageCommitInput, UsageReservation, UsageSettlement, WithdrawalIntent,
} from "./types";

export { computeExtractionDigest } from "./discovery";
export { computeTranslationEvidenceDigest } from "./publication";

async function listRefresh(tx: Session, at: number, limit: number) {
  const state = await siteState(tx);
  return (await tx.query(`SELECT * FROM refresh_event WHERE incarnation=? AND acknowledged_at IS NULL AND next_retry_at<=?
    ORDER BY revision LIMIT ?`, [state.incarnation, integer(at, "refresh time"), integer(limit, "refresh limit", 1, 100)]))
    .map(row => ({ id: str(row, "id"), incarnation: state.incarnation, revision: num(row, "revision"),
      kind: str(row, "kind") as PublicChange["kind"], slugs: parse<string[]>(row, "slugs"),
      categoryIds: parse<string[]>(row, "categories"), attempts: num(row, "attempts") }));
}

async function assertEditorialSubject(tx: Session, item?: SourceItemState) {
  if (item && !await first(tx, `SELECT 1 FROM source_item i JOIN source s ON s.id=i.source_id
    JOIN publisher p ON p.id=i.publisher_id WHERE i.id=? AND i.stage=? AND i.stage_digest=? AND i.revision=?
    AND s.enabled=1 AND p.enabled=1`, [item.id, item.stage, item.inputDigest, item.revision])) {
    throw new DbError("Editorial source or item changed");
  }
}

export function createWriter(target: DatabaseTarget, options: { clock?: () => number; mediaDeliveryOrigin?: string } = {}) {
  const mediaDeliveryOrigin = options.mediaDeliveryOrigin === undefined
    ? undefined : (target.kind === "local" ? publication.validateMediaDeliveryBase(options.mediaDeliveryOrigin)
      : publication.validateMediaDeliveryOrigin(options.mediaDeliveryOrigin));
  const db = connect(target, "writer");
  const clock = () => integer((options.clock ?? Date.now)(), "current time");
  const fenced = <T>(fence: Fence, operation: (tx: Session, now: number) => Promise<T>) =>
    db.write(async tx => {
      const now = clock();
      await assertFence(tx, fence, now);
      const result = await operation(tx, now);
      await assertFence(tx, fence, clock());
      return result;
    });

  return {
    putPublisher: (input: PublisherInput) => db.write(tx => discovery.putPublisher(tx, input)),
    putSource: (input: SourceInput) => db.write(tx => discovery.putSource(tx, input)),
    isEnabledPublisher: (publisherId: string) => db.read(tx => discovery.isEnabledPublisher(tx, publisherId)),
    getEnabledDiscoverySource: (sourceId: string) => db.read(tx => discovery.getEnabledDiscoverySource(tx, sourceId)),
    seedJokeSource: (input: SourceInput) => db.write(tx => discovery.seedJokeSource(tx, input)),
    getJokeSource: (sourceId: string, enabledOnly = true) => db.read(tx => discovery.getJokeSource(tx, sourceId, enabledOnly)),
    getEnabledMediaSource: (sourceId: string) => db.read(tx => discovery.getEnabledMediaSource(tx, sourceId)),
    getImageSubject: (fence: Fence, item: SourceItemState) => fenced(fence, tx => discovery.getImageSubject(tx, item)),
    checkImageCandidate: (fence: Fence, image: ImageCommitInput["image"], categoryId: string) =>
      fenced(fence, (tx, now) => publication.inspectImageCandidate(tx, now, image, categoryId)),
    checkImageAssignment: (fence: Fence, image: ImageCommitInput["image"]) =>
      fenced(fence, tx => publication.checkImageAssignment(tx, image)),
    getIngestionOrigin: (origin: string) => db.read(tx => discovery.ingestionOrigin(tx, origin)),
    getIngestionRobots: (origin: string, at: number) => db.read(tx => discovery.ingestionRobots(tx, origin, at)),
    getLatestIngestionRobots: (origin: string) => db.read(tx => discovery.ingestionRobots(tx, origin)),
    cacheIngestionRobots: (fence: Fence, origin: string, text: string) =>
      fenced(fence, (tx, now) => discovery.cacheIngestionRobots(tx, now, origin, text)),
    acquireJokeFetch: (fence: Fence, origin: string, requestId: string) =>
      fenced(fence, (tx, now) => discovery.acquireJokeFetch(tx, now, origin, requestId)),
    releaseJokeFetch: (fence: Fence, origin: string, requestId: string) =>
      fenced(fence, tx => discovery.releaseJokeFetch(tx, origin, requestId)),
    beginIngestionRequest: (fence: Fence, origin: string, delayMs: number,
      authority?: { sourceId: string; revision: number; publisherId?: string; item?: SourceItemState; indexedMedia?: true; jokeAdmissionId?: string }) =>
      fenced(fence, (tx, now) => discovery.beginIngestionRequest(tx, now, origin, delayMs, authority)),
    finishIngestionRequest: (fence: Fence, origin: string, retryAt?: number) =>
      fenced(fence, (tx, now) => discovery.finishIngestionRequest(tx, now, origin, retryAt)),
    getPollState: (sourceId: string) => db.read(tx => discovery.pollState(tx, sourceId)),
    claim: (input: ClaimInput) => db.write(async tx => {
      const job = nonempty(input.job, "job name");
      const owner = nonempty(input.owner, "lease owner");
      const now = clock();
      const dueAt = integer(input.dueAt, "due slot", 0, now);
      const expires = integer(now + integer(input.ttlMs, "lease duration", 1, 86_400_000), "lease expiry");
      const active = await first(tx, "SELECT * FROM job_lease WHERE name=?", [job]);
      if (active && num(active, "expires_at") > now) return null;
      const run = await first(tx, "SELECT finished_at,reason,retry_at FROM job_run WHERE job=? AND due_at=?", [job, dueAt]);
      if (run) {
        const retryAt = optionalNum(run, "retry_at");
        if (retryAt === null && run.finished_at !== null) return null;
        if (retryAt !== null && retryAt > now) {
          const mayWake = job === publicationJob && run.reason !== "media-capacity" && await hasDueRelease(tx, now);
          if (!mayWake) return null;
        }
      }
      const token = integer((active ? num(active, "token") : 0) + 1, "lease fence", 1);
      await tx.run(`INSERT INTO job_lease VALUES (?,?,?,?) ON CONFLICT(name) DO UPDATE SET
        owner=excluded.owner,expires_at=excluded.expires_at,token=excluded.token`, [job, owner, expires, token]);
      await tx.run(`INSERT INTO job_run (job,due_at,owner,token,started_at) VALUES (?,?,?,?,?)
        ON CONFLICT(job,due_at) DO UPDATE SET owner=excluded.owner,token=excluded.token,started_at=excluded.started_at,
          finished_at=NULL,outcome=NULL,reason=NULL,retry_at=NULL`,
        [job, dueAt, owner, token, now]);
      const fence: Fence = { job, owner, token, incarnation: (await siteState(tx)).incarnation };
      return fence;
    }),
    heartbeat: (fence: Fence, ttlMs: number) => fenced(fence, async (tx, now) => {
      const expiresAt = integer(now + integer(ttlMs, "lease duration", 1, 86_400_000), "lease expiry");
      await expectChange(tx, "UPDATE job_lease SET expires_at=? WHERE name=? AND token=?", [expiresAt, fence.job, fence.token]);
      return expiresAt;
    }),
    finishClaim: (fence: Fence, outcome: "success" | "failure" | "hold", itemCount: number, reason?: string, retryAt?: number) =>
      db.write(async tx => {
        const now = clock();
        await assertFence(tx, fence, now);
        await expectChange(tx, `UPDATE job_run SET finished_at=?,outcome=?,item_count=COALESCE(item_count,0)+?,reason=?,retry_at=?
          WHERE job=? AND token=? AND finished_at IS NULL`,
          [now, outcome, integer(itemCount, "run count"), reason ? nonempty(reason, "run reason") : null,
            retryAt === undefined ? null : integer(retryAt, "job retry time"), fence.job, fence.token]);
        await expectChange(tx, "UPDATE job_lease SET expires_at=? WHERE name=? AND token=?", [now, fence.job, fence.token]);
      }),
    upsertItem: (fence: Fence, sourceId: string, input: SourceItemInput) => fenced(fence, tx => discovery.upsertItem(tx, sourceId, input)),
    commitPoll: (fence: Fence, input: PollCommitInput) => fenced(fence, (tx, now) => discovery.commitPoll(tx, now, input)),
    importUploadedLinks: (fence: Fence, batchDigest: string, links: string[]) =>
      fenced(fence, (tx, now) => discovery.importUploadedLinks(tx, now, batchDigest, links)),
    getItemState: (id: string) => db.read(async tx => discovery.mapItem(await discovery.itemRow(tx, id))),
    listDueSources: (at: number, limit = 100) => db.read(tx => discovery.listDueSources(tx, at, limit)),
    findRecentClusters: (at: number, limit = 500) => db.read(tx => discovery.findRecentClusters(tx, at, limit)),
    preferredExtraction: (clusterId: string) => db.read(tx => discovery.preferredExtraction(tx, clusterId)),
    listStageItems: (stage: ItemStage, at: number, limit = 100) => db.read(tx => discovery.listStageItems(tx, stage, at, limit)),
    listExtractionCandidates: (at: number, turn: "early" | "late") =>
      db.read(tx => discovery.listStageItems(tx, "summary-passed", at, 500, turn)),
    getCurrentExtraction: (id: string, inputDigest: string) => db.read(tx => discovery.getCurrentExtraction(tx, id, inputDigest)),
    editorialContext: (itemId: string) => db.read(async tx => {
      const row = await first(tx, `SELECT i.*,p.name FROM source_item i JOIN publisher p ON p.id=i.publisher_id
        WHERE i.id=?`, [itemId]);
      if (!row) throw new DbError("Unknown editorial item");
      const reviews = await tx.query(`SELECT r.id,r.stage,r.decision,r.raw_decision,r.stress,r.rubric_version,r.attempt,r.flags,r.tags,r.reasons FROM review r
        JOIN source_item i ON i.id=r.item_id WHERE i.id=? AND
        ((r.stage='summary' AND r.digest=i.content_digest) OR (r.stage='full' AND r.digest=i.stage_digest))
        ORDER BY r.attempt DESC`, [itemId]);
      const recent = await tx.query("SELECT headline FROM public_article ORDER BY release_seq DESC LIMIT 20");
      return { item: discovery.mapItem(row), publisher: str(row, "name"), recent: recent.map(r => str(r, "headline")),
        candidate: { sourceId: str(row, "source_id"), publisherId: str(row, "publisher_id"), url: str(row, "canonical_url"),
          headline: str(row, "headline"), description: optionalStr(row, "description"), language: str(row, "language") },
        reviews: reviews.map(r => ({ id: str(r, "id"), stage: str(r, "stage"), decision: str(r, "decision"),
          attempt: num(r, "attempt"), rubricVersion: str(r, "rubric_version"), rawDecision: str(r, "raw_decision"),
          stress: optionalNum(r, "stress"), reasons: parse<string[]>(r, "reasons"), flags: parse<string[]>(r, "flags"), tags: parse<string[]>(r, "tags") })) };
    }),
    prepareAndSchedule: (fence: Fence, input: ArticlePreparation) => fenced(fence, async (tx, now) => {
      const article = await publication.prepareArticle(tx, input);
      return publication.schedule(tx, { articleId: input.id, expectedRevision: article.revision,
        policyVersion: input.policyVersion, dueAt: now });
    }),
    getArticleFetchAttempt: (itemId: string) => db.read(tx => discovery.getArticleFetchAttempt(tx, itemId)),
    reserveArticleFetch: (fence: Fence, item: SourceItemState, sourceRevision?: number) =>
      fenced(fence, (tx, now) => discovery.reserveArticleFetch(tx, now, item, sourceRevision)),
    finishArticleFetch: (fence: Fence, id: string, receipt: ArticleFetchReceipt) =>
      fenced(fence, (tx, now) => discovery.finishArticleFetch(tx, now, id, receipt)),
    commitStage: (fence: Fence, input: StageCommitInput) => fenced(fence, (tx, now) => discovery.commitStage(tx, now, input)),
    putCategory: (fence: Fence, input: CategoryInput) => fenced(fence, (tx, now) => publication.putCategory(tx, now, input)),
    commitImage: (fence: Fence, input: ImageCommitInput) => fenced(fence, (tx, now) => publication.commitImage(tx, input, mediaDeliveryOrigin, now)),
    commitEditorialImage: (fence: Fence, input: ImageCommitInput) => fenced(fence, async (tx, now) => {
      if (!input.selection) throw new DbError("Editorial image requires a selection");
      const result = await publication.commitImage(tx, input, mediaDeliveryOrigin, now);
      await tx.run(`INSERT INTO editorial_image_selection(item_id,extraction_digest,category_id,image_id,review_id,source_revision)
        VALUES(?,?,?,?,?,?) ON CONFLICT(item_id,extraction_digest,category_id) DO UPDATE SET
        image_id=excluded.image_id,review_id=excluded.review_id,source_revision=excluded.source_revision`,
        [input.item.id, input.item.inputDigest, input.selection.categoryId, result.imageId, result.imageReviewId,
          input.selection.sourceRevision]);
      return result;
    }),
    editorialImage: (fence: Fence, item: SourceItemState, categoryId: string) => fenced(fence, async tx => {
      await discovery.getImageSubject(tx, item);
      const row = await first(tx, `SELECT e.image_id,e.review_id FROM editorial_image_selection e
        JOIN image i ON i.id=e.image_id JOIN source s ON s.id=i.source_id
        JOIN public_category c ON c.id=e.category_id JOIN review r ON r.id=e.review_id
        WHERE e.item_id=? AND e.extraction_digest=? AND e.category_id=? AND s.enabled=1 AND s.config_revision=e.source_revision
        AND r.item_id=e.item_id AND r.stage='image' AND r.decision='pass'`, [item.id, item.inputDigest, categoryId]);
      return row ? { imageId: str(row, "image_id"), imageReviewId: str(row, "review_id") } : null;
    }),
    recentImageUses: (since: number, limit = 3000) => db.read(tx => publication.recentImageUses(tx, since, limit)),
    projectedLiveBytes: (id: string) => db.read(tx => publication.projectedLiveBytes(tx, id)),
    prepareArticle: (fence: Fence, input: ArticlePreparation) => fenced(fence, tx => publication.prepareArticle(tx, input)),
    holdArticle: (fence: Fence, input: HoldArticleInput) => fenced(fence, tx => publication.holdArticle(tx, input)),
    schedule: (fence: Fence, input: ScheduleInput) => fenced(fence, tx => publication.schedule(tx, input)),
    listDue: (at: number, limit = 50) => db.read(async tx =>
      (await tx.query(`SELECT id,revision,policy_version,due_at FROM article WHERE state='scheduled' AND due_at<=?
        ORDER BY due_at,id LIMIT ?`, [integer(at, "due time"), integer(limit, "due limit", 1, 500)]))
        .map(row => ({ id: str(row, "id"), revision: num(row, "revision"), policyVersion: str(row, "policy_version"), dueAt: num(row, "due_at") }))),
    publishReady: (fence: Fence, input: ReleaseInput) => fenced(fence, (tx, now) => publication.publishReady(tx, now, input)),
    releaseDue: (fence: Fence, policyVersion: string) => fenced(fence, (tx, now) => releaseDue(tx, now, policyVersion)),
    featureHour: (fence: Fence, hour?: number, articleIds?: string[]) =>
      fenced(fence, (tx, now) => publication.featureHour(tx, now, hour ?? Math.floor(now / featureHourMs) * featureHourMs, articleIds)),
    ingestJoke: (fence: Fence, input: ObservedJokeInput) => fenced(fence, tx => jokes.ingestJoke(tx, input)),
    ingestCapturedJokePage: (fence: Fence, page: JokePage, mode: "cached" | "live", sourceRevision?: number) =>
      fenced(fence, tx => jokes.ingestCapturedJokePage(tx, page, mode, sourceRevision)),
    ingestJokePage: (fence: Fence, inputs: readonly ObservedJokeInput[], mode: "cached" | "live") =>
      fenced(fence, async tx => {
        integer(inputs.length, "joke page size", 0, 500);
        const results: Awaited<ReturnType<typeof jokes.ingestJoke>>[] = [];
        for (const input of inputs) results.push(await jokes.ingestJoke(tx, input, mode === "cached"));
        return results;
      }),
    buildJokePool: (fence: Fence, input: BuildJokePoolInput) => fenced(fence, (tx, now) => jokes.buildJokePool(tx, now, input)),
    putJoke: (fence: Fence, input: JokeInput) => fenced(fence, tx => jokes.putJoke(tx, input)),
    reviewJoke: (fence: Fence, id: string, inputDigest: string, review: ReviewInput) =>
      fenced(fence, tx => jokes.reviewJoke(tx, id, inputDigest, review)),
    listApprovedJokes: (limit = 500) => db.read(tx => jokes.listApprovedJokes(tx, limit)),
    createJokePool: (fence: Fence, input: JokePoolInput) => fenced(fence, (tx, now) => jokes.createJokePool(tx, now, input)),
    getCostBalance: (period: string) => db.read(tx => accounting.getCostBalance(tx, period)),
    hasEditorialUsage: ([firstId, secondId = firstId]: readonly [string, string?]) => db.read(async tx =>
      !!await first(tx, "SELECT 1 FROM llm_usage WHERE request_id IN (?,?) LIMIT 1", [firstId, secondId])),
    editorialResult: (usageId: string, fingerprint: string) => db.read(async tx => {
      const row = await first(tx, `SELECT m.response_json FROM editorial_model_result m JOIN llm_usage u
        ON u.request_id=m.usage_id WHERE m.usage_id=? AND m.request_digest=? AND u.status='confirmed'`, [usageId, fingerprint]);
      return row ? { output: parse<unknown>(row, "response_json") } : null;
    }),
    confirmEditorialResult: (fence: Fence, usageId: string, fingerprint: string, output: unknown,
      receipt: Extract<UsageSettlement, { kind: "confirmed" }>) => fenced(fence, async (tx, now) => {
        await accounting.settleUsage(tx, now, usageId, receipt);
        await tx.run("INSERT INTO editorial_model_result(usage_id,request_digest,response_json) VALUES(?,?,?)",
          [usageId, fingerprint, JSON.stringify(output)]);
      }),
    authorizeEditorialDispatch: (fence: Fence, requestId: string, item?: SourceItemState) => fenced(fence, async tx => {
      await assertEditorialSubject(tx, item);
      if (!await first(tx, `SELECT 1 FROM llm_usage u JOIN cost_control c ON c.singleton=1
        WHERE u.request_id=? AND u.status='reserved' AND c.frozen=0`, [requestId])) {
        throw new DbError("Model dispatch no longer authorized");
      }
    }),
    reserveEditorialUsage: (fence: Fence, input: UsageReservation, item?: SourceItemState) => fenced(fence, async (tx, now) => {
      await assertEditorialSubject(tx, item);
      return accounting.reserveUsage(tx, now, input);
    }),
    reserveUsage: (fence: Fence, input: UsageReservation) => fenced(fence, (tx, now) => accounting.reserveUsage(tx, now, input)),
    settleUsage: (fence: Fence, id: string, receipt: UsageSettlement) =>
      fenced(fence, (tx, now) => accounting.settleUsage(tx, now, id, receipt)),
    getQuotaBalance: (period: string) => db.read(tx => accounting.getQuotaBalance(tx, period)),
    observeQuota: (fence: Fence, input: QuotaObservation) => fenced(fence, (tx, now) => accounting.observeQuota(tx, now, input)),
    reserveObject: (fence: Fence, input: ObjectOperation) => fenced(fence, (tx, now) => accounting.reserveObject(tx, now, input)),
    reserveRecoveryObject: (fence: Fence, input: ObjectOperation) =>
      fenced(fence, (tx, now) => accounting.reserveObject(tx, now, input, true)),
    authorizeObjectDispatch: (fence: Fence, id: string, timeoutMs: number, observationAt: number) =>
      fenced(fence, (tx, now) => accounting.authorizeObjectDispatch(tx, now, id, timeoutMs, observationAt)),
    settleObject: (fence: Fence, id: string, receipt: ObjectSettlement) =>
      fenced(fence, (tx, now) => accounting.settleObject(tx, now, id, receipt)),
    withdraw: (fence: Fence, input: WithdrawalIntent) => fenced(fence, (tx, now) => publication.withdraw(tx, now, input)),
    listRefresh: (at: number, limit = 50) => db.read(tx => listRefresh(tx, at, limit)),
    listDueRefresh: (fence: Fence, limit = 50) => fenced(fence, (tx, now) => listRefresh(tx, now, limit)),
    nextRefreshAt: (fence: Fence) => fenced(fence, async tx => {
      const row = await first(tx, `SELECT MIN(next_retry_at) AS due FROM refresh_event
        WHERE incarnation=? AND acknowledged_at IS NULL`, [fence.incarnation]);
      return row ? optionalNum(row, "due") : null;
    }),
    finishRefresh: (fence: Fence, id: string, expectedAttempts: number, nextRetryAt?: number) => fenced(fence, async (tx, now) => {
      const row = await first(tx, "SELECT * FROM refresh_event WHERE id=? AND incarnation=?", [id, fence.incarnation]);
      if (!row || row.attempts !== expectedAttempts) throw new DbError("Stale refresh receipt");
      if (row.acknowledged_at !== null) return false;
      await expectChange(tx, "UPDATE refresh_event SET attempts=attempts+1,acknowledged_at=?,next_retry_at=? WHERE id=?",
        [nextRetryAt === undefined ? now : null, nextRetryAt === undefined ? now : integer(nextRetryAt, "refresh retry time", now + 1), id]);
      return true;
    }),
    beginRestoredIncarnation: (fence: Fence, replay: RestoreInputs = {}) => db.write(async tx => {
      const now = clock();
      await assertFence(tx, fence, now);
      const { withdrawals = [], unknownUsage = [], unknownObjects = [] } = replay;
      if (withdrawals.length + unknownUsage.length + unknownObjects.length > 1000) {
        throw new DbError("Restore replay exceeds transaction bound");
      }
      await tx.run("UPDATE cost_control SET frozen=1 WHERE singleton=1");
      await tx.run("UPDATE quota_control SET frozen=1 WHERE singleton=1");
      for (const intent of withdrawals) await publication.withdraw(tx, now, intent, true);
      for (const { at, attempt } of unknownUsage) {
        await accounting.reserveUsage(tx, integer(at, "usage journal time", 0, now), attempt, true);
        await accounting.settleUsage(tx, now, attempt.requestId, { kind: "unknown" });
      }
      for (const { at, attempt, recovery } of unknownObjects) {
        await accounting.reserveObject(tx, integer(at, "object journal time", 0, now), attempt, Boolean(recovery), true);
        await accounting.settleObject(tx, now, attempt.id, { kind: "unknown" });
      }
      await publication.rebuildArticleProjections(tx, mediaDeliveryOrigin);
      await assertFence(tx, fence, clock());
      await tx.run("UPDATE job_lease SET expires_at=0");
      await tx.run("DELETE FROM public_change");
      await expectChange(tx, "UPDATE site_state SET incarnation=? WHERE singleton=1", [randomBytes(16).toString("hex")]);
      await emitChange(tx, now, "restore");
      return siteState(tx);
    }),
    close: () => db.close(),
  };
}

export type PublicationWriter = ReturnType<typeof createWriter>;
