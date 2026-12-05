import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { afterEach, expect, test, vi } from "vitest";
import { readAttemptJournal } from "../../lib/db/attempt-journal";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";
import { renditionByteCaps, renditionRoles } from "../../lib/db/types";
import type { ReviewInput, StageCommitInput } from "../../lib/db/types";
import { computeExtractionDigest, createWriter } from "../../lib/db/writer";
import { createImageIndex } from "../../lib/images/candidates";
import { imageDigest } from "../../lib/images/storage";
import type { ImmutableStore } from "../../lib/images/storage";
import { pilots, redditOAuthSource } from "../../lib/ingestion/sources";
import type { Dispatch } from "../../lib/ingestion/fetch";
import { imageVerifier } from "../../worker/editorial/image";
import { createEditorialModel } from "../../worker/editorial/model";
import { createImageWorker } from "../../worker/images/prepare";
import type { ImageVerifier } from "../../worker/images/prepare";

const initial = Date.UTC(2026, 10, 1, 12);
const origin = "https://delivery.example.org";
const commons = "https://commons.example.org";
const stock = "https://stock.example.org";
const lead = "https://sciencemag.cz/wp-content/uploads/synthetic.png";
const period = "fixture-month";
const cleanups: Array<() => void> = [];
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); });

const review = (id: string): ReviewInput => ({
  id, rubricVersion: "fixture", promptVersion: "fixture", model: "fixture", schemaVersion: 1, attempt: 0,
  stress: 0, novelty: 8, interest: 9, credibility: 9, confidence: 1,
  flags: [], tags: [], reasons: [], rawDecision: "pass", decision: "pass",
});
const suitable: ImageVerifier = async request => ({
  binding: request.binding, version: "synthetic-review/1", safety: "safe", relevance: "relevant", attribution: "verified",
  depicts: request.provenance.origin === "publisher" ? "actual-subject" : "contextual-illustration",
  crops: { thumb: "suitable", portrait: "suitable", "small-wide": "suitable", "card-wide": "suitable", "article-lead": "suitable" },
  alt: "Testovací krajina",
});

async function makeFixture(discoveredOnReddit = false) {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-images-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const filename = join(dir, "test.sqlite");
  const target = { kind: "local" as const, filename };
  let now = initial;
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const migrator = createMigrator(target, clock.now);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const writer = createWriter(target, { clock: clock.now, mediaDeliveryOrigin: origin });
  const reader = createReader(target);
  cleanups.push(reader.close, writer.close);

  const pilot = pilots[0];
  const discovery = discoveredOnReddit ? redditOAuthSource : pilot.source;
  await writer.putSource({ ...discovery, enabled: true });
  await writer.putPublisher({ ...pilot.publisher, enabled: true });
  for (const id of ["commons", "stock"]) {
    const url = id === "commons" ? commons : stock;
    await writer.putSource({
      id, kind: "image", adapterKey: id, adapterVersion: "fixture", url, language: "cs",
      attribution: id, enabled: true, hostPaths: [url + "/assets/"], revision: 1,
    });
  }
  const fence = (await writer.claim({ job: "worker", owner: "fixture", dueAt: now, ttlMs: 3_600_000 }))!;
  await writer.putCategory(fence, { id: "garden", slug: "zahrada", label: "Zahrada", active: true });
  const observe = (allocatedBytes = 2_000_000, lease = fence) => writer.observeQuota(lease, {
    period, startsAt: initial, endsAt: initial + 31 * 86_400_000, measuredAt: clock.now(), validUntil: clock.now() >= initial + 86_400_000 ? clock.now() + 60_000 : initial + 3600_000,
    allocatedBytes, measuredPhysicalBytes: 0, historicalPeakBytes: 0, classALimit: allocatedBytes ? 100 : 0,
    classBLimit: allocatedBytes ? 100 : 0, usedAUpperBound: 0, usedBUpperBound: 0, recoveryA: allocatedBytes ? 2 : 0, recoveryB: allocatedBytes ? 2 : 0,
  });
  async function item(id: string, options: { credited?: boolean } = {}, lease = fence) {
    const url = "https://sciencemag.cz/" + id + "/";
    let state = await writer.upsertItem(lease, discovery.id, {
      id, publisherId: pilot.publisher.id, canonicalUrl: url,
      headline: "Nová komunitní zahrada", language: "cs", observedAt: clock.now(), contentDigest: imageDigest("item-" + id),
      cluster: { id: "cluster-" + id, fingerprint: imageDigest("cluster-" + id), headlineTokens: id },
    });
    const commit = async (result: StageCommitInput["result"]) => {
      state = await writer.commitStage(lease, {
        itemId: id, expectedStage: state.stage, expectedRevision: state.revision, inputDigest: state.inputDigest, result,
      });
    };
    await commit({ kind: "prefilter", decision: "pass" });
    await commit({ kind: "summary", review: review(id + "-summary") });
    const fetch = await writer.reserveArticleFetch(lease, state);
    const bodyDigest = imageDigest("body-" + id);
    await writer.finishArticleFetch(lease, fetch.id, { kind: "received", bodyDigest });
    const extraction = {
      id: id + "-original", fetchAttemptId: fetch.id, adapterVersion: discovery.adapterVersion, bodyDigest,
      outcome: "clean" as const, sourceUrl: url, language: "cs", headline: "Nová komunitní zahrada",
      perex: "Sousedé otevřeli zahradu.", paragraphs: ["Příběh popisuje místo a lidi."], captions: [],
      figures: [{ url: lead, lead: true, ...(options.credited === false ? {} : { credit: "Foto vydavatele" }) }],
    };
    await commit({ kind: "extraction", extraction: { ...extraction, extractedDigest: computeExtractionDigest(extraction) } });
    await commit({ kind: "full", review: review(id + "-full") });
    return state;
  }

  const fixtures = {
    publisher: await sharp({ create: { width: 1000, height: 700, channels: 3, background: "#2a8245" } }).png().toBuffer(),
    pool: await sharp({ create: { width: 940, height: 720, channels: 3, background: "#135fd0" } }).png().toBuffer(),
  };
  const calls: string[] = [];
  const chunk = async function* (data: Buffer) { yield data; };
  const dispatch: Dispatch = async ({ url }) => {
    calls.push(url.href);
    if (url.pathname === "/robots.txt") {
      return { status: 200, headers: { "content-type": "text/plain" }, body: chunk(Buffer.from("User-agent: *\nAllow: /\n")) };
    }
    const data = url.origin === commons ? fixtures.pool : fixtures.publisher;
    return { status: 200, headers: { "content-type": "image/png" }, body: chunk(data) };
  };
  const entries: Parameters<typeof createImageIndex>[0] = [
    { origin: "stock", sourceId: "stock", sourcePageUrl: stock + "/record", assetUrl: stock + "/assets/photo.png",
      creator: "Stock fixture", credit: "Stock fixture", tags: ["komunitní zahrada"] },
    { origin: "commons", sourceId: "commons", sourcePageUrl: commons + "/record", assetUrl: commons + "/assets/photo.png",
      creator: "Commons fixture", credit: "Commons credit", license: "CC BY 4.0", tags: ["zahrada"] },
  ];
  const journalPath = join(dir, "attempts.ndjson");
  const network = { dispatch, resolve: async () => ["93.184.216.34"] };
  const memory = new Map<string, Buffer>();
  const create = vi.fn<ImmutableStore["create"]>(async ({ key, data, digest }) => {
    expect(readAttemptJournal(journalPath).at(-1)).toMatchObject({ kind: "object", at: clock.now(), attempt: { key, digest, kind: "put" } });
    if (memory.has(key)) return { kind: "exists" };
    memory.set(key, Buffer.from(data));
    return { kind: "created", digest: imageDigest(data), bytes: data.length };
  });
  const read = vi.fn<ImmutableStore["read"]>(async ({ key }) => {
    expect(readAttemptJournal(journalPath).at(-1)).toMatchObject({ kind: "object", attempt: { key, kind: "get" } });
    return memory.get(key) ?? null;
  });
  const store = { create, read };
  const worker = (verify?: ImageVerifier, path = journalPath, pool = entries) => createImageWorker({
    writer, storage: { bucket: "fixture", deliveryOrigin: origin, period, journalPath: path, store },
    network, index: createImageIndex(pool), verify, clock,
  });
  return { writer, reader, fence, item, worker, calls, memory, store, journalPath, filename, observe, clock, entries };
}

test("publishes a Reddit-discovered original with its publisher's verified credit independently of publisher RSS", async () => {
  const f = await makeFixture(true);
  await f.observe();
  const item = await f.item("reddit-lead");
  expect(await f.writer.getEnabledDiscoverySource(pilots[0].source.id)).toBeNull();
  const result = await f.worker(suitable).prepareImages(f.fence, item, "garden");
  expect(result).toMatchObject({ status: "verified", image: { origin: "publisher", credit: "Foto vydavatele" } });
  if (result.status !== "verified") throw new Error(result.reason);
  expect(f.calls).toEqual(["https://sciencemag.cz/robots.txt", lead]);
  const prepared = await f.writer.prepareArticle(f.fence, {
    id: "reddit-lead", slug: "reddit-lead", item, categoryId: "garden", imageId: result.imageId,
    imageReviewId: result.imageReviewId, summaryReviewId: "reddit-lead-summary", fullReviewId: "reddit-lead-full",
    policyVersion: "fixture", tags: [], originalId: "reddit-lead-v1",
  });
  const scheduled = await f.writer.schedule(f.fence, {
    articleId: prepared.id, expectedRevision: prepared.revision, dueAt: f.clock.now(), policyVersion: "fixture",
  });
  await f.writer.publishReady(f.fence, { articleId: prepared.id, expectedRevision: scheduled.revision, policyVersion: "fixture" });
  expect(await f.reader.getArticle("reddit-lead")).toMatchObject({
    publisher: { name: "Sciencemag.cz", url: "https://sciencemag.cz/reddit-lead/" },
    image: { credit: "Foto vydavatele", illustration: false },
  });
});

test("selects and publishes an approved publisher lead with five immutable attributed renditions", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  await f.observe();
  const item = await f.item("lead");
  const verify = vi.fn<ImageVerifier>(async (evidence, signal) => {
    expect(evidence.crops.map(crop => crop.role)).toEqual(renditionRoles);
    expect(evidence.crops.every(crop => imageDigest(crop.bytes) === crop.digest)).toBe(true);
    expect(evidence.story.extractedDigest).toBe(item.inputDigest);
    return suitable(evidence, signal);
  });
  const worker = f.worker(verify);
  const result = await worker.prepareImages(f.fence, item, "garden");
  expect(result.status).toBe("verified");
  if (result.status !== "verified") throw new Error(result.reason);
  expect(f.calls).toEqual(["https://sciencemag.cz/robots.txt", lead]);
  expect(result.renditions.every(r => r.bytes <= renditionByteCaps[r.role] && r.url === `${origin}/${r.digest}/${r.role}.webp`)).toBe(true);
  expect((await worker.prepareImages(f.fence, item, "garden"))).toEqual(result);
  expect(f.store.create).toHaveBeenCalledTimes(5);
  const article = await f.writer.prepareArticle(f.fence, {
    id: "lead", slug: "lead", item, categoryId: "garden", imageId: result.imageId, imageReviewId: result.imageReviewId,
    summaryReviewId: "lead-summary", fullReviewId: "lead-full", policyVersion: "fixture", tags: [], originalId: "lead-v1",
  });
  const scheduled = await f.writer.schedule(f.fence, {
    articleId: article.id, expectedRevision: article.revision, dueAt: f.clock.now(), policyVersion: "fixture",
  });
  await f.writer.publishReady(f.fence, { articleId: article.id, expectedRevision: scheduled.revision, policyVersion: "fixture" });
  expect(await f.reader.getArticle("lead")).toMatchObject({ image: { credit: "Foto vydavatele", illustration: false } });
  const hour = Math.floor(f.clock.now() / 3_600_000) * 3_600_000 + 3_600_000;
  await f.writer.heartbeat(f.fence, 2 * 3_600_000);
  await f.clock.sleep(hour - f.clock.now());
  await f.writer.featureHour(f.fence, hour, ["lead"]);
  expect((await f.reader.getFeatures(hour, undefined, "garden")).map(card => card.id)).toEqual(["lead"]);
  expect(await f.reader.getFeatures(hour, undefined, "another")).toEqual([]);

  const duplicate = await f.item("duplicate");
  const attempted = vi.fn<ImageVerifier>(async request => ({ binding: request.binding, decision: "hold" }));
  expect(await f.worker(attempted).prepareImages(f.fence, duplicate, "garden")).toMatchObject({ status: "held" });
  expect(attempted).not.toHaveBeenCalled(); // Exact publisher lead and perceptually identical solid-color crops are skipped.
  expect(f.store.create).toHaveBeenCalledTimes(5);
});

test("uncertain publisher evidence falls through to an attributed indexed Commons illustration before stock", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  await f.observe();
  const item = await f.item("fallback");
  const result = await f.worker(async (request, signal) => request.provenance.origin === "publisher"
    // Simulates a valid-looking approval for a different story and pixel set.
    ? { ...await suitable(request, signal), binding: imageDigest("wrong-evidence") } as Awaited<ReturnType<ImageVerifier>>
    : suitable(request, signal)).prepareImages(f.fence, item, "garden");
  expect(result).toMatchObject({
    status: "verified", illustrationCaption: "Ilustrační foto",
    image: { origin: "commons", credit: "Commons credit", creator: "Commons fixture", illustration: true, license: "CC BY 4.0" },
  });
  expect(f.calls).toEqual(["https://sciencemag.cz/robots.txt", lead, commons + "/robots.txt", commons + "/assets/photo.png"]);
});

test.each(["contextual-illustration", "actual-subject", "unknown"] as const)(
  "an indexed Commons photo permits illustration or uncertainty and holds mismatched output: %s",
  { timeout: 15_000 },
  async depicts => {
    const f = await makeFixture();
    await f.observe();
    const item = await f.item("archival", { credited: false });
    const model = createEditorialModel({
      writer: f.writer, apiKey: "fixture", projectId: "proj_fixture", journalPath: f.journalPath, now: f.clock.now,
      primary: { model: "fixture", priceVersion: "fixture", expiresAt: initial + 86_400_000, contextTokens: 10_000,
        maxOutputTokens: 500, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 },
      transport: async (_url, init) => {
        const payload = JSON.parse(String(init?.body));
        const { binding, cropOrder } = JSON.parse(payload.input[0].content[0].text);
        const output = { binding, safe: true, relevant: true, credited: true, depicts, alt: "Historický snímek zahrady",
          crops: Object.fromEntries(cropOrder.map((role: string) => [role, true])) };
        return Response.json({ model: "fixture", id: "fixture-vision", status: "completed",
          usage: { input_tokens: 100, output_tokens: 100 },
          output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }] });
      },
    });
    const request = vi.spyOn(model, "request");
    const verify = imageVerifier(model, f.writer, f.fence, item);
    const result = await f.worker(verify, f.journalPath, f.entries.filter(entry => entry.origin === "commons"))
      .prepareImages(f.fence, item, "garden");
    const call = request.mock.calls[0][1];
    expect(call.prompt.schema).toMatchObject({
      properties: { depicts: { enum: ["contextual-illustration", "unknown"] } },
    });
    expect(call.prompt.instructions).toContain("even if it shows the same place or subject");
    expect(call.subject).toBe("editorial-vision/3/" + JSON.parse(call.prompt.input).binding);
    if (depicts === "contextual-illustration") {
      expect(result).toMatchObject({ status: "verified", image: { origin: "commons", illustration: true } });
    } else {
      expect(result).toEqual({ status: "held", reason: "no-suitable-image" });
      expect(f.store.create).not.toHaveBeenCalled();
    }
  },
);

test("missing and inconclusive review hold the item before dispatching any storage operations", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  const initialItem = await f.item("no-review");
  expect(await f.worker().prepareImages(f.fence, initialItem, "garden"))
    .toEqual({ status: "held", reason: "image-review-unavailable" });
  expect(f.calls).toHaveLength(0);
  const item = await f.item("no-suitable", { credited: false });
  const verify = vi.fn<ImageVerifier>(async request => ({ binding: request.binding, decision: "reject" }));
  expect(await f.worker(verify).prepareImages(f.fence, item, "garden")).toEqual({ status: "held", reason: "no-suitable-image" });
  expect(verify).toHaveBeenCalledTimes(2);
  expect(f.calls).not.toContain(lead);
  expect(await f.writer.getItemState(item.id)).toMatchObject({ stage: "held" });
  expect(f.store.create).not.toHaveBeenCalled();
  expect(await f.reader.scanCards({ limit: 5 })).toMatchObject({ cards: [] });
});

test("ambiguous partial upload stays charged and never assigns a partial manifest", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  await f.observe();
  const item = await f.item("partial");
  const actual = f.store.create.getMockImplementation()!;
  let number = 0;
  f.store.create.mockImplementation(async input => {
    const result = await actual(input);
    if (++number === 2) throw new Error("reply lost");
    return result;
  });
  expect(await f.worker(suitable).prepareImages(f.fence, item, "garden")).toMatchObject({ status: "held" });
  const first = [...f.memory.values()][0];
  const second = [...f.memory.values()][1];
  expect(await f.writer.getQuotaBalance(period)).toMatchObject({ knownPhysicalBytes: first.length, reservedPutBytes: second.length, usedA: 2 });
  expect(readAttemptJournal(f.journalPath)).toHaveLength(2);
  const db = new DatabaseSync(f.filename, { readOnly: true });
  try {
    expect(db.prepare("SELECT count(*) AS n FROM rendition").get()?.n).toBe(0);
    expect(db.prepare("SELECT status FROM object_operation ORDER BY rowid").all().map(row => row.status)).toEqual(["confirmed", "unknown"]);
  } finally { db.close(); }
});

test("conditional create collision verifies the existing bytes and refuses a mismatching key", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  await f.observe();
  const item = await f.item("collision");
  f.store.create.mockImplementationOnce(async ({ key, data }) => {
    f.memory.set(key, Buffer.from(data));
    return { kind: "exists" };
  });
  f.store.create.mockImplementationOnce(async ({ key, data }) => {
    f.memory.set(key, Buffer.alloc(data.length, 0x5a));
    return { kind: "exists" };
  });
  expect(await f.worker(suitable).prepareImages(f.fence, item, "garden")).toMatchObject({ status: "held" });
  expect(f.store.create).toHaveBeenCalledTimes(2);
  expect(f.store.read).toHaveBeenCalledTimes(2);
  expect(readAttemptJournal(f.journalPath).map(entry => entry.kind === "object" && entry.attempt.kind)).toEqual(["put", "get", "put", "get"]);
  const [confirmed, uncertain] = [...f.memory.values()];
  expect(await f.writer.getQuotaBalance(period)).toMatchObject({
    knownPhysicalBytes: confirmed.length, reservedPutBytes: uncertain.length, usedA: 2, usedB: 2,
  });
});

test("a missing quota observation or failed journal append causes zero provider calls", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  const unobserved = await f.item("unobserved");
  expect(await f.worker(suitable).prepareImages(f.fence, unobserved, "garden")).toMatchObject({ status: "held" });
  expect(f.store.create).not.toHaveBeenCalled();

  await f.observe();
  const journalUnavailable = await f.item("journal-unavailable");
  const badPath = join(f.filename, "cannot-append");
  expect(await f.worker(suitable, badPath).prepareImages(f.fence, journalUnavailable, "garden")).toMatchObject({ status: "held" });
  expect(f.store.create).not.toHaveBeenCalled();
  expect(await f.writer.getQuotaBalance(period)).toMatchObject({ knownPhysicalBytes: 0, usedA: 1 });
  expect((await f.writer.getQuotaBalance(period))!.reservedPutBytes).toBeGreaterThan(0);
});

test("published stock usage remains in cooldown after withdrawal through the exact 30-day boundary", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  await f.observe();
  const item = await f.item("stock-use", { credited: false });
  const result = await f.worker(async (request, signal) => request.provenance.origin === "stock"
    ? suitable(request, signal)
    : { binding: request.binding, decision: "reject" }).prepareImages(f.fence, item, "garden");
  if (result.status !== "verified") throw new Error(result.reason);
  expect(result.image.origin).toBe("stock");
  const article = await f.writer.prepareArticle(f.fence, {
    id: item.id, slug: item.id, item, categoryId: "garden", imageId: result.imageId, imageReviewId: result.imageReviewId,
    summaryReviewId: item.id + "-summary", fullReviewId: item.id + "-full", policyVersion: "fixture", tags: [], originalId: item.id + "-v1",
  });
  const scheduled = await f.writer.schedule(f.fence, {
    articleId: article.id, expectedRevision: article.revision, dueAt: f.clock.now(), policyVersion: "fixture",
  });
  const usedAt = f.clock.now();
  await f.writer.publishReady(f.fence, { articleId: article.id, expectedRevision: scheduled.revision, policyVersion: "fixture" });
  expect(await f.reader.getArticle(item.id)).toMatchObject({ image: { illustrationCaption: "Ilustrační foto" } });
  await f.writer.withdraw(f.fence, { requestId: "test-withdraw", actor: "fixture", targetKind: "article", targetId: article.id, reason: "fixture" });
  expect(await f.reader.getArticle(item.id)).toBeNull();
  await f.writer.finishClaim(f.fence, "success", 1);
  for (let day = 1; day <= 31; day++) {
    const when = usedAt + day * 86_400_000;
    await f.clock.sleep(when - f.clock.now());
    const fence = (await f.writer.claim({ job: "worker", owner: "later-fixture", dueAt: when, ttlMs: 60_000 }))!;
    expect(await f.writer.checkImageCandidate(fence, result.image, "garden")).toBe(day === 31 ? "Image repeats in the latest 39 releases" : day < 30 ? "Pool image cooldown cannot clear" : null);
    if (day === 30) {
      await f.observe(2_000_000, fence);
      const next = await f.item("stock-reused", { credited: false }, fence);
      const changedAlt = "Jiný ověřený alternativní text";
      const fresh = await f.worker(async (request, signal) => {
        if (request.provenance.origin !== "stock") return { binding: request.binding, decision: "reject" };
        return { ...await suitable(request, signal), alt: changedAlt } as Awaited<ReturnType<ImageVerifier>>;
      }).prepareImages(fence, next, "garden");
      expect(fresh).toMatchObject({ status: "verified", imageId: result.imageId, image: { alt: changedAlt } });
      if (fresh.status !== "verified") throw new Error(fresh.reason);
      expect(fresh.imageReviewId).not.toBe(result.imageReviewId);
      expect(fresh.renditions).toEqual(result.renditions);
      expect(f.store.create).toHaveBeenCalledTimes(5);
      const reusing = await f.writer.prepareArticle(fence, {
        id: next.id, slug: next.id, item: next, categoryId: "garden", imageId: fresh.imageId, imageReviewId: fresh.imageReviewId,
        summaryReviewId: next.id + "-summary", fullReviewId: next.id + "-full", policyVersion: "fixture", tags: [], originalId: next.id + "-v1",
      });
      const staged = await f.writer.schedule(fence, {
        articleId: reusing.id, expectedRevision: reusing.revision, dueAt: f.clock.now(), policyVersion: "fixture",
      });
      await f.writer.publishReady(fence, { articleId: reusing.id, expectedRevision: staged.revision, policyVersion: "fixture" });
      expect(await f.reader.getArticle(next.id)).toMatchObject({ image: { alt: changedAlt } });
      const db = new DatabaseSync(f.filename, { readOnly: true });
      try { expect(db.prepare("SELECT alt FROM image WHERE id=?").get(result.imageId)?.alt).toBe(result.image.alt); }
      finally { db.close(); }
    }
    await f.writer.finishClaim(fence, "success", 0);
  }
});

test("the quota expiry margin is checked again after reservation and journal before the provider", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  const item = await f.item("expired-quota-window");
  await f.clock.sleep(3_590_000);
  await f.observe();
  expect(await f.worker(suitable).prepareImages(f.fence, item, "garden")).toMatchObject({ status: "held" });
  expect(f.store.create).not.toHaveBeenCalled();
  expect(readAttemptJournal(f.journalPath)).toHaveLength(1);
  expect((await f.writer.getQuotaBalance(period))!.reservedPutBytes).toBeGreaterThan(0);
});

test.each(["put", "get"] as const)("revoked quota after a %s reservation blocks the provider call", { timeout: 15_000 }, async kind => {
  const f = await makeFixture();
  await f.observe();
  const item = await f.item("revoked-quota");
  if (kind === "get") f.store.create.mockResolvedValueOnce({ kind: "exists" });
  const reserve = f.writer.reserveObject;
  f.writer.reserveObject = async (...args) => {
    const result = await reserve(...args);
    if (result.created && args[1].kind === kind) {
      await f.clock.sleep(1);
      await f.observe(0);
    }
    return result;
  };
  expect(await f.worker(suitable).prepareImages(f.fence, item, "garden")).toMatchObject({ status: "held" });
  expect(f.store.create).toHaveBeenCalledTimes(kind === "get" ? 1 : 0);
  expect(f.store.read).not.toHaveBeenCalled();
  expect(readAttemptJournal(f.journalPath)).toHaveLength(kind === "get" ? 2 : 1);
  expect(await f.writer.getQuotaBalance(period)).toMatchObject({
    knownPhysicalBytes: 0, allocatedBytes: 0, usedA: 1, usedB: kind === "get" ? 1 : 0,
  });
  expect((await f.writer.getQuotaBalance(period))!.reservedPutBytes).toBeGreaterThan(0);
});

test("non-object verifier outputs durably hold with zero storage writes", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  const item = await f.item("malformed-review");
  const verify = vi.fn(async () => "malformed") as unknown as ImageVerifier;
  expect(await f.worker(verify).prepareImages(f.fence, item, "garden")).toEqual({ status: "held", reason: "no-suitable-image" });
  expect(await f.writer.getItemState(item.id)).toMatchObject({ stage: "held" });
  expect(f.store.create).not.toHaveBeenCalled();
});

test("a full, rejected Commons tier still reaches the eligible stock candidate", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  await f.observe();
  const item = await f.item("shortlist", { credited: false });
  const [stockEntry, commonsEntry] = f.entries;
  const pool = [...Array.from({ length: 8 }, (_, n) => ({ ...commonsEntry, assetUrl: commonsEntry.assetUrl + "-" + n })), stockEntry];
  const verify = vi.fn<ImageVerifier>(async (request, signal) => request.provenance.origin === "stock"
    ? suitable(request, signal) : { binding: request.binding, decision: "reject" });
  expect(await f.worker(verify, f.journalPath, pool).prepareImages(f.fence, item, "garden")).toMatchObject({
    status: "verified", image: { origin: "stock" },
  });
  const tiers = verify.mock.calls.map(([request]) => request.provenance.origin);
  expect(tiers.at(-1)).toBe("stock");
  expect(tiers.slice(0, -1).every(tier => tier === "commons")).toBe(true);
  expect(tiers.length).toBeGreaterThan(1);
  expect(tiers.length).toBeLessThanOrEqual(8);
});

test("incompatible asset metadata skips that candidate before writing and reaches stock", { timeout: 15_000 }, async () => {
  const f = await makeFixture();
  await f.observe();
  const first = await f.item("original-commons", { credited: false });
  const original = await f.worker(suitable).prepareImages(f.fence, first, "garden");
  expect(original).toMatchObject({ status: "verified", image: { origin: "commons", credit: "Commons credit" } });
  const second = await f.item("conflicting-commons", { credited: false });
  const [stockEntry, commonsEntry] = f.entries;
  const providerCalls = f.store.create.mock.calls.length;
  const candidate = { ...commonsEntry, credit: "Different approved credit", focalPoint: { x: 0.3, y: 0.4 } };
  expect(await f.worker(suitable, f.journalPath, [candidate, stockEntry]).prepareImages(f.fence, second, "garden"))
    .toMatchObject({ status: "verified", image: { origin: "stock", credit: "Stock fixture" } });
  expect(f.store.create).toHaveBeenCalledTimes(providerCalls + 5);
  const db = new DatabaseSync(f.filename, { readOnly: true });
  try {
    expect(db.prepare("SELECT credit,focal_x AS x,focal_y AS y FROM image WHERE origin='commons'").get())
      .toMatchObject({ credit: "Commons credit", x: 0.5, y: 0.5 });
  } finally { db.close(); }
});
