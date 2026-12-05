import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { createPublicationWorker } from "../../worker/publication/cycle";
import { createNewsWorker } from "../../worker/editorial/cycle";
import { createEditorialModel } from "../../worker/editorial/model";
import { connect } from "../../lib/db/connection";
import { createMigrator } from "../../lib/db/migrator";
import { renditionRoles } from "../../lib/db/types";
import type { ArticlePreparation, RenditionInput, ReviewInput, SourceItemInput } from "../../lib/db/types";

const dirs: string[] = [];
const closes: Array<() => void> = [];
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const day = Date.UTC(2026, 10, 29, 12);
const mediaOrigin = "https://media.example.org";
afterEach(() => {
  for (const close of closes.splice(0)) close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function fixture(ttlMs = 3_600_000, startedAt = day) {
  const { createWriter } = await import("../../lib/db/writer");
  const { createReader } = await import("../../lib/db/reader");
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-store-"));
  dirs.push(dir);
  const filename = join(dir, "test.sqlite");
  const target = { kind: "local" as const, filename };
  let now = startedAt;
  const clock = () => now;
  const migrator = createMigrator(target, clock);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const writer = createWriter(target, { clock, mediaDeliveryOrigin: mediaOrigin });
  const reader = createReader(target, { clock, cursorKey: Buffer.alloc(32, 19) });
  closes.push(() => reader.close(), () => writer.close());
  const fence = (await writer.claim({ job: "cycle", owner: "worker", dueAt: day, ttlMs }))!;
  return { target, filename, clock, writer, reader, fence, advance: (ms: number) => { now += ms; } };
}

function item(id: string, publisherId = "p", language = "cs"): SourceItemInput {
  return {
    id, publisherId, language, canonicalUrl: `https://example.org/${id}`,
    externalId: `external-${id}`, aliases: [`alias-${id}`],
    headline: "Soukromý vstup", description: "Soukromý popis", observedAt: day,
    contentDigest: sha(`discovery-${id}`),
    cluster: { id: `cluster-${id}`, fingerprint: sha(`cluster-${id}`), headlineTokens: id },
  };
}

const review = (id: string, decision: "pass" | "hold" = "pass"): ReviewInput => ({
  id, rubricVersion: "v1", promptVersion: "v1", model: "recorded", schemaVersion: 1, attempt: 0,
  stress: 0, novelty: 8, interest: 9, credibility: 9, confidence: 1,
  flags: [], tags: [], reasons: [], rawDecision: decision, decision,
});

async function sources(f: Awaited<ReturnType<typeof fixture>>) {
  for (const id of ["p", "q"]) {
    await f.writer.putPublisher({ id, domain: `${id}.example.org`, name: `Vydavatel ${id}`, language: "cs", enabled: true, revision: 1 });
  }
  for (const id of ["link-one", "link-two", "images", "jokes"] as const) {
    const kind = id === "images" ? "image" : id === "jokes" ? "joke" : "link";
    await f.writer.putSource({ id, kind, adapterKey: id, adapterVersion: "v1",
      url: `https://${id}.example.org/feed`, language: "cs", attribution: id, enabled: true, revision: 1 });
  }
  await f.writer.putCategory(f.fence, { id: "root", slug: "veda", label: "Věda", active: true });
  await f.writer.putCategory(f.fence, { id: "sub", slug: "vesmir", label: "Vesmír", parentId: "root", active: true });
}

async function prepare(f: Awaited<ReturnType<typeof fixture>>, id: string, options: {
  sourceId?: string; publisherId?: string; language?: string; omitTranslation?: boolean; tags?: string[]; fullReviewTags?: string[]; interest?: number;
  renditionUrl?: string; categoryId?: string; imageWidth?: number; renditions?: RenditionInput[];
  amendTranslation?: (value: NonNullable<ArticlePreparation["translation"]>) => void | Promise<void>;
  summaryReview?: Partial<ReviewInput>; fullRubricVersion?: string;
} = {}) {
  const { writer, fence } = f;
  const language = options.language ?? "cs";
  const input = item(id, options.publisherId, language);
  let state = await writer.upsertItem(fence, options.sourceId ?? "link-one", input);
  const commit = async (result: Parameters<typeof writer.commitStage>[1]["result"]) => {
    state = await writer.commitStage(fence, { itemId: state.id,
      expectedStage: state.stage, expectedRevision: state.revision, inputDigest: state.inputDigest, result });
  };
  const original = { language, headline: "Complete original", perex: "Complete preview",
    paragraphs: ["First paragraph", "Second paragraph"], captions: ["First caption"] };
  await commit({ kind: "prefilter", decision: "pass" });
  await commit({ kind: "summary", review: { ...review(`summary-${id}`), ...options.summaryReview } });
  const fetch = await f.writer.reserveArticleFetch(f.fence, state);
  expect(fetch.created).toBe(true);
  await f.writer.finishArticleFetch(f.fence, fetch.id, { kind: "received", bodyDigest: sha(id) });
  const extractedDigest = sha(JSON.stringify([original.language, original.headline, original.perex,
    original.paragraphs, original.captions, null, null, input.canonicalUrl, null]));
  await commit({ kind: "extraction", extraction: { ...original, id: `extract-${id}`, fetchAttemptId: fetch.id, adapterVersion: "v1",
    bodyDigest: sha(id), extractedDigest, outcome: "clean", sourceUrl: input.canonicalUrl } });
  await commit({ kind: "full", review: { ...review(`full-${id}`), interest: options.interest ?? 9, tags: options.fullReviewTags ?? [],
    ...(options.fullRubricVersion ? { rubricVersion: options.fullRubricVersion } : {}) } });
  expect(await f.writer.getCurrentExtraction(id, state.inputDigest)).toMatchObject({ id: `extract-${id}`, paragraphs: original.paragraphs });
  const renditions = options.renditions ?? renditionRoles.map(role => ({ role, objectKey: "bucket/shared.webp",
    url: options.renditionUrl ?? `${mediaOrigin}/${sha("shared")}/${role}.webp`, digest: sha("shared"), bytes: 20, width: 380, height: 220, recipeVersion: "v1" }));
  await f.writer.observeQuota(f.fence, observation(f.clock()));
  for (const [key, rendition] of new Map(renditions.map(r => [r.objectKey, r]))) {
    const id = "upload-" + key;
    const upload = await f.writer.reserveObject(f.fence, { id, period: "nov",
      kind: "put", key, digest: rendition.digest, bytes: rendition.bytes });
    if (upload.created) await f.writer.settleObject(f.fence, id, { kind: "confirmed" });
  }
  await writer.commitImage(fence, { item: state, review: review(`img-review-${id}`), renditions, image: {
    id: `img-${id}`, origin: "commons", sourceId: "images", sourcePageUrl: `https://images.example.org/${id}`,
    assetUrl: `https://images.example.org/${id}.jpg`, normalizedUrl: `https://images.example.org/${id}.jpg`,
    digest: sha(id), dHash: sha(id).slice(0,16), width: options.imageWidth ?? 1000, height: 700, focalX: 0.5, focalY: 0.5,
    credit: "Photo credit", illustration: true, alt: "Hvězdy", family: id,
  } });
  const czech = { ...original, id: `cs-${id}`, language: "cs", headline: "Celý český titulek", perex: "Český perex",
    paragraphs: ["První odstavec", "Druhý odstavec"], captions: ["Popisek"], model: "recorded", modelVersion: "v1",
    deterministicFidelity: "pass" as const, semanticFidelity: "pass" as const };
  const extractionId = `extract-${id}`;
  const fullReviewId = `full-${id}`;
  const translation: ArticlePreparation["translation"] = language === "cs" || options.omitTranslation ? undefined : {
    ...czech, extractionId, extractionDigest: extractedDigest, fullReviewId,
    fidelityDigest: sha(JSON.stringify([extractionId, extractedDigest, fullReviewId,
      czech.language, czech.headline, czech.perex, czech.paragraphs, czech.captions, czech.model, czech.modelVersion])),
  };
  if (translation) await options.amendTranslation?.(translation);
  return writer.prepareArticle(fence, {
    id, slug: id, item: state, categoryId: options.categoryId ?? "sub", imageId: `img-${id}`, imageReviewId: `img-review-${id}`,
    summaryReviewId: `summary-${id}`, fullReviewId, policyVersion: "v1", tags: options.tags ?? [],
    originalId: `original-${id}`, translation,
  });
}

async function schedule(f: Awaited<ReturnType<typeof fixture>>, id: string, revision: number) {
  return f.writer.schedule(f.fence, { articleId: id, expectedRevision: revision, dueAt: f.clock(), policyVersion: "v1" });
}

async function publish(f: Awaited<ReturnType<typeof fixture>>, id: string, revision: number) {
  return f.writer.publishReady(f.fence, { articleId: id, expectedRevision: revision, policyVersion: "v1" });
}

it.each(["dobrovinky-editorial-v2", "dobrovinky-editorial-v3"])("qualifies a %s context hold for acquisition, preparation and historical replay", async rubricVersion => {
  const f = await fixture();
  await sources(f);
  const ready = await prepare(f, "context-story", {
    summaryReview: { rubricVersion, stress: 2, flags: ["needs_context"], rawDecision: "hold", decision: "hold" },
  });
  const scheduled = await schedule(f, ready.id, ready.revision);
  await publish(f, ready.id, scheduled.revision);
  await f.writer.beginRestoredIncarnation(f.fence);
  expect((await f.reader.scanCards({ limit: 10 })).cards).toHaveLength(1);
});

it("keeps historical v2 screening receipts without redispatching the same input", async () => {
  const f = await fixture();
  await sources(f);
  const discovered = await f.writer.upsertItem(f.fence, "link-one", item("older-review"));
  const prefiltered = await f.writer.commitStage(f.fence, { itemId: discovered.id, expectedStage: discovered.stage,
    expectedRevision: discovered.revision, inputDigest: discovered.inputDigest, result: { kind: "prefilter", decision: "pass" } });
  await f.writer.commitStage(f.fence, { itemId: prefiltered.id, expectedStage: prefiltered.stage,
    expectedRevision: prefiltered.revision, inputDigest: prefiltered.inputDigest,
    result: { kind: "summary", review: { ...review("old-summary", "hold"), rubricVersion: "dobrovinky-editorial-v2",
      stress: 2, flags: ["screen-snapshot=historical"] } } });
  const before = (await f.writer.editorialContext(discovered.id)).reviews;
  const dispatches: string[] = [];
  const worker = createNewsWorker({ writer: f.writer, clock: { now: f.clock, sleep: async () => {} },
    model: { strongerModel: "recorded-stronger", async request(_fence, call) {
      dispatches.push(call.subject);
      throw new Error("Unexpected model dispatch");
    } },
    storage: { bucket: "fixture", deliveryOrigin: mediaOrigin, period: "fixture", journalPath: f.filename + ".ndjson",
      store: { async create() { throw new Error("Unexpected image creation"); }, async read() { return null; } } },
    ingestion: { async tick() { return { status: "coalesced" }; } },
  });
  await worker.tick();
  expect(dispatches).toEqual([]);
  expect((await f.writer.editorialContext(discovered.id)).reviews).toEqual(before);
  expect(await f.writer.getItemState(discovered.id)).toMatchObject({ stage: "held" });
});

it.each([
  { case: "confirmed primary", purpose: "summary", attempt: 0, status: "confirmed", held: true },
  { case: "reserved escalation", purpose: "summary", attempt: 1, status: "reserved", held: true },
  { case: "unknown escalation", purpose: "summary", attempt: 1, status: "unknown", held: true },
  { case: "changed input", purpose: "summary", attempt: 0, status: "confirmed", held: false },
  { case: "another phase", purpose: "full", attempt: 0, status: "confirmed", held: false },
] as const)("checks orphaned v2 usage before v3 screening: $case", async scenario => {
  const f = await fixture();
  await sources(f);
  const original = item("interrupted-review");
  const prefilter = async (input: SourceItemInput) => {
    const discovered = await f.writer.upsertItem(f.fence, "link-one", input);
    return f.writer.commitStage(f.fence, { itemId: discovered.id, expectedStage: discovered.stage,
      expectedRevision: discovered.revision, inputDigest: discovered.inputDigest, result: { kind: "prefilter", decision: "pass" } });
  };
  const previous = await prefilter(original);
  const subject = "dobrovinky-editorial-v2/" + previous.id + "/" + previous.inputDigest;
  const logicalWorkId = sha(JSON.stringify([subject, scenario.purpose, scenario.attempt]));
  const usageId = "editorial-" + logicalWorkId;
  const rate = { model: "fixture-primary", priceVersion: "fixture", expiresAt: day + 300_000, contextTokens: 10_000,
    maxOutputTokens: 100, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 };
  const outbound: string[] = [];
  const model = createEditorialModel({ writer: f.writer, now: f.clock, apiKey: "fixture", projectId: "proj_fixture",
    journalPath: f.filename + ".ndjson", primary: rate, stronger: { ...rate, model: "fixture-stronger" },
    transport: async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      const { snapshot } = JSON.parse(request.input[0].content[0].text);
      outbound.push(snapshot);
      if (snapshot === "historical-v2" && scenario.status === "unknown") throw new Error("Lost response");
      const output = { snapshot, stress: 1, core_subject_traumatic: false, flags: [], topic_tags: ["gardens"],
        interest: 3, credibility: 3, novelty: 2, category: "zahrady", image_ok: null, decision: "publish",
        confidence: 0.9, reason: "Fixture assessment." };
      return Response.json({ id: "fixture-result", model: request.model, status: "completed", usage: { input_tokens: 100, output_tokens: 50 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }] });
    } });
  if (scenario.status === "reserved") {
    await f.writer.reserveEditorialUsage(f.fence, { requestId: usageId, logicalWorkId, purpose: scenario.purpose,
      model: "fixture-stronger", priceVersion: rate.priceVersion, maxInputTokens: 100, maxOutputTokens: 100,
      otherBillableUnits: 0, boundMicroUsd: 1, possibleChargedDays: ["2026-11-29"] }, previous);
  } else {
    const pending = model.request(f.fence, { subject, purpose: scenario.purpose, attempt: scenario.attempt, item: previous,
      prompt: { schemaName: "editorial_" + scenario.purpose + "_v2", instructions: "Archived protocol fixture",
        input: JSON.stringify({ snapshot: "historical-v2" }), schema: {} } });
    if (scenario.status === "unknown") await expect(pending).rejects.toThrow("Lost response");
    else expect((await pending).usageId).toBe(usageId);
  }
  const current = scenario.case === "changed input"
    ? await prefilter({ ...original, observedAt: day + 1, contentDigest: sha("updated-source-input") }) : previous;
  expect((await f.writer.editorialContext(current.id)).reviews).toEqual([]);
  const db = new DatabaseSync(f.filename, { readOnly: true });
  try {
    const usage = db.prepare("SELECT * FROM llm_usage WHERE request_id=?");
    const storedResult = db.prepare("SELECT * FROM editorial_model_result WHERE usage_id=?");
    const before = usage.get(usageId);
    const beforeResult = storedResult.get(usageId);
    expect(before).toMatchObject({ status: scenario.status });
    if (scenario.status === "confirmed") expect(beforeResult).toBeDefined();
    const countBefore = outbound.length;
    await createNewsWorker({ writer: f.writer, model, clock: { now: f.clock, sleep: async () => {} },
      storage: { bucket: "fixture", deliveryOrigin: mediaOrigin, period: "fixture", journalPath: f.filename + ".ndjson",
        store: { async create() { throw new Error("Unexpected image creation"); }, async read() { return null; } } },
      ingestion: { async tick() { return { status: "coalesced" }; } },
    }).tick();
    expect(outbound).toHaveLength(countBefore + (scenario.held ? 0 : 1));
    expect(await f.writer.getItemState(current.id)).toMatchObject({ stage: scenario.held ? "held" : "summary-passed" });
    expect((await f.writer.editorialContext(current.id)).reviews).toHaveLength(scenario.held ? 0 : 1);
    if (scenario.held) {
      expect(db.prepare("SELECT reason FROM source_item WHERE id=?").get(current.id))
        .toEqual({ reason: "editorial-legacy-screening-usage" });
    }
    expect(usage.get(usageId)).toEqual(before);
    expect(storedResult.get(usageId)).toEqual(beforeResult);
  } finally { db.close(); }
});

it.each(["dobrovinky-editorial-v2", "dobrovinky-editorial-v3"])("requires an edition for a %s full pass in preparation, publication and replay", async rubricVersion => {
  const f = await fixture();
  await sources(f);
  await expect(prepare(f, "without-edition", { fullRubricVersion: rubricVersion })).rejects.toThrow("requires a Czech edition");
  const setRubric = (value: string) => {
    const writable = new DatabaseSync(f.filename);
    try { writable.prepare("UPDATE review SET rubric_version=? WHERE id='full-admission-story'").run(value); }
    finally { writable.close(); }
  };
  // An isolated backwards-compatibility control simulates an invalid held or restored article.
  const ready = await prepare(f, "admission-story");
  const scheduled = await schedule(f, ready.id, ready.revision);
  setRubric(rubricVersion);
  await expect(publish(f, ready.id, scheduled.revision)).rejects.toThrow("requires a Czech edition");
  setRubric("v1");
  await publish(f, ready.id, scheduled.revision);
  setRubric(rubricVersion);
  await expect(f.writer.beginRestoredIncarnation(f.fence)).rejects.toThrow("requires a Czech edition");
});

function observation(now: number, bytes = 8_000_000_000) {
  return { period: "nov", startsAt: day - 300_000, endsAt: day + 86_400_000,
    measuredAt: now, validUntil: now + 30_000, allocatedBytes: bytes, measuredPhysicalBytes: 0,
    historicalPeakBytes: 0, classALimit: 100, classBLimit: 100, usedAUpperBound: 0, usedBUpperBound: 0,
    recoveryA: 2, recoveryB: 2 };
}

function mediaRenditions(set: string, bucket = "bucket"): RenditionInput[] {
  return renditionRoles.map(role => {
    const digest = sha(set + ":" + role);
    return { role, digest, objectKey: `${bucket}/${digest}.webp`, url: `${mediaOrigin}/${digest}/${role}.webp`,
      bytes: 30, width: 380, height: 220, recipeVersion: "v1" };
  });
}

async function granted(f: Pick<Awaited<ReturnType<typeof fixture>>, "target">, rendition: Pick<RenditionInput, "digest" | "role" | "objectKey">) {
  const { lookupPublishedMediaGrant } = await import("../../lib/db/published-media");
  const db = connect(f.target, "reader");
  try { return await db.read(tx => lookupPublishedMediaGrant(tx, rendition)); }
  finally { db.close(); }
}

function bindHistoricalImageReview(db: DatabaseSync, id: string) {
  const imageId = "img-" + id;
  const { extractionDigest } = db.prepare("SELECT digest AS extractionDigest FROM extraction WHERE id=?").get("extract-" + id)!;
  const manifest = db.prepare(`SELECT role,object_key,url,digest,bytes,width,height,recipe_version
    FROM rendition WHERE image_id=? ORDER BY role`).all(imageId).map(row => Object.values(row));
  // Schema 2 reviewed the manifest URL verbatim alongside the verified object metadata.
  db.prepare("UPDATE review SET digest=? WHERE id=?")
    .run(sha(JSON.stringify([extractionDigest, imageId, sha(id), manifest])), "img-review-" + id);
}

it("deduplicates discovery aliases and atomically advances only a successful poll watermark", async () => {
  const f = await fixture();
  await sources(f);
  const a = item("a");
  const first = await f.writer.upsertItem(f.fence, "link-one", a);
  expect(await f.writer.upsertItem(f.fence, "link-one", { ...a, id: "different" })).toEqual(first);
  const duplicate = { ...a, id: "by-alias", canonicalUrl: "https://example.org/alias-a", externalId: undefined };
  expect(await f.writer.upsertItem(f.fence, "link-one", duplicate)).toEqual(first);
  expect(await f.writer.commitPoll(f.fence, { sourceId: "link-one", expectedWatermark: 0,
    nextDueAt: day, result: { kind: "items", items: [a], etag: "etag-1" } })).toMatchObject({ watermark: 1, etag: "etag-1" });
  expect(await f.writer.commitPoll(f.fence, { sourceId: "link-one", expectedWatermark: 1,
    nextDueAt: day, result: { kind: "failure", reason: "parse" } })).toMatchObject({ watermark: 1, failures: 1, etag: "etag-1" });
  await expect(f.writer.commitPoll(f.fence, { sourceId: "link-one", expectedWatermark: 0,
    nextDueAt: day, result: { kind: "not-modified" } })).rejects.toThrow(/watermark/);
  const db = new DatabaseSync(f.filename);
  try {
    expect(db.prepare("SELECT COUNT(*) AS n FROM source_item").get()?.n).toBe(1);
    expect(() => db.exec("INSERT INTO item_alias VALUES ('link-two','wrong-source','a')")).toThrow(/foreign key/i);
    expect(() => db.exec("INSERT INTO story_cluster SELECT 'dup',canonical_url,fingerprint,content_digest,headline_tokens,observed_at,NULL,0 FROM story_cluster LIMIT 1")).toThrow(/unique/i);
  } finally { db.close(); }
});

it("rejects stale stage inputs, expired fences, and a previous owner after reclaim", async () => {
  const f = await fixture(60_000);
  await sources(f);
  await f.writer.upsertItem(f.fence, "link-one", item("a"));
  const commit = { itemId: "a", expectedStage: "discovered" as const, expectedRevision: 0,
    inputDigest: sha("wrong"), result: { kind: "prefilter" as const, decision: "pass" as const } };
  await expect(f.writer.commitStage(f.fence, commit)).rejects.toThrow(/stale/i);
  f.advance(60000);
  await expect(f.writer.upsertItem(f.fence, "link-one", item("late"))).rejects.toThrow(/fence/i);
  const reclaimed = (await f.writer.claim({ job: "cycle", owner: "new-owner", dueAt: day, ttlMs: 5000 }))!;
  expect(reclaimed.token).toBeGreaterThan(f.fence.token);
  await expect(f.writer.upsertItem(f.fence, "link-one", item("old"))).rejects.toThrow(/fence/i);
  expect(await f.writer.upsertItem(reclaimed, "link-one", item("new"))).toMatchObject({ id: "new" });
});

it("publishes Czech originals or complete foreign pairs and omits held or private data", async () => {
  const f = await fixture();
  await sources(f);
  const a = await prepare(f, "article-cs");
  expect(await f.reader.getArticle("article-cs")).toBeNull();
  const scheduled = await schedule(f, "article-cs", a.revision);
  await publish(f, "article-cs", scheduled.revision);
  f.advance(900_000);
  const b = await prepare(f, "article-en", { language: "en" });
  const paired = await schedule(f, "article-en", b.revision);
  await publish(f, "article-en", paired.revision);
  await expect(prepare(f, "held", { language: "en", omitTranslation: true })).rejects.toThrow(/Czech translation/i);
  expect(await f.reader.getArticle("held")).toBeNull();
  expect(await f.reader.getArticle("article-cs")).toMatchObject({ original: null, czech: { language: "cs" } });
  expect(await f.reader.getArticle("article-en")).toMatchObject({
    czech: { language: "cs", headline: "Celý český titulek" }, original: { language: "en", headline: "Complete original" },
  });
  const page = await f.reader.scanCards({ categoryId: "root", limit: 100 });
  expect(page.cards.map(card => card.id)).toEqual(["article-en", "article-cs"]);
  expect(JSON.stringify(page)).not.toMatch(/Soukromý|"objectKey"|"review"|"stage"/i);
  const { openLocalFile } = await import("../../lib/db/connection");
  const admin = new DatabaseSync(f.filename);
  try {
    expect(admin.prepare("SELECT COUNT(*) AS n FROM stored_object").get()?.n).toBe(1);
    expect(admin.prepare("SELECT COUNT(*) AS n FROM rendition WHERE object_key='bucket/shared.webp'").get()?.n).toBe(15);
    expect(() => admin.exec("INSERT INTO rendition SELECT * FROM rendition LIMIT 1")).toThrow(/unique/i);
    expect(() => admin.exec("DELETE FROM stored_object")).toThrow(/foreign key/i);
  } finally { admin.close(); }
  const ro = openLocalFile(f.filename, true);
  try {
    expect(ro.prepare("PRAGMA query_only").get()?.query_only).toBe(1);
    expect(() => ro.exec("DELETE FROM source_item")).toThrow(/readonly/i);
    expect(() => ro.exec("CREATE TABLE forbidden (id INTEGER)")).toThrow(/readonly/i);
  } finally { ro.close(); }
});

it("rolls back release, use record, outbox, and sequence when projection insertion fails", async () => {
  const f = await fixture();
  await sources(f);
  const item = await prepare(f, "atomic");
  const scheduled = await schedule(f, "atomic", item.revision);
  const db = new DatabaseSync(f.filename);
  try {
    const before = await f.reader.getState();
    db.exec("CREATE TRIGGER forced_projection_failure BEFORE INSERT ON public_article BEGIN SELECT RAISE(ABORT,'fixture projection failure'); END");
    await expect(publish(f, "atomic", scheduled.revision)).rejects.toThrow(/fixture projection failure/);
    expect(await f.reader.getState()).toEqual(before);
    expect(await f.reader.getArticle("atomic")).toBeNull();
    expect(db.prepare("SELECT state FROM article").get()?.state).toBe("scheduled");
    expect(db.prepare("SELECT COUNT(*) AS n FROM image_use").get()?.n).toBe(0);
    expect(await granted(f, { digest: sha("shared"), role: "thumb", objectKey: "bucket/shared.webp" })).toBeNull();
    db.exec("DROP TRIGGER forced_projection_failure");
    await expect(publish(f, "atomic", scheduled.revision)).resolves.toMatchObject({ releaseSeq: 1 });
    expect(await publish(f, "atomic", scheduled.revision)).toMatchObject({ releaseSeq: 1 });
  } finally { db.close(); }
});

it("grants exactly the five ready roles only when a scheduled article actually releases", async () => {
  const f = await fixture();
  await sources(f);
  const renditions = mediaRenditions("exact");
  const [thumb, portrait] = renditions;
  const article = await prepare(f, "exact", { renditions });
  expect(await granted(f, thumb)).toBeNull();
  const scheduled = await schedule(f, article.id, article.revision);
  expect(await granted(f, thumb)).toBeNull();
  await publish(f, article.id, scheduled.revision);
  for (const rendition of renditions) expect(await granted(f, rendition)).toBe(rendition.bytes);
  expect(await granted(f, { ...thumb, role: portrait.role })).toBeNull();
  expect(await granted(f, { ...thumb, digest: portrait.digest })).toBeNull();
  expect(await granted(f, { ...thumb, objectKey: portrait.objectKey })).toBeNull();

  const db = new DatabaseSync(f.filename);
  try {
    db.prepare("UPDATE stored_object SET bytes=bytes+1 WHERE key=?").run(thumb.objectKey);
    expect(await granted(f, thumb)).toBeNull();
    db.prepare("UPDATE stored_object SET bytes=bytes-1,digest=? WHERE key=?").run(portrait.digest, thumb.objectKey);
    expect(await granted(f, thumb)).toBeNull();
    expect(await granted(f, portrait)).toBe(portrait.bytes);
  } finally { db.close(); }
});

it("migrates only exact verified schema-11 release evidence, including already withdrawn articles, once", async () => {
  const f = await fixture(2 * 3_600_000);
  await sources(f);
  const [historical, changed, held, scheduledOnly, mismatched, invalidDelivery] = [
    "historical", "historical-edited", "held", "scheduled", "wrong-use", "invalid-delivery",
  ]
    .map(id => ({ id, media: mediaRenditions(id) }));
  for (const entry of [historical, changed, mismatched, invalidDelivery]) {
    const article = await prepare(f, entry.id, { renditions: entry.media });
    const scheduled = await schedule(f, article.id, article.revision);
    await publish(f, article.id, scheduled.revision);
    f.advance(900_000);
  }
  const waiting = await prepare(f, scheduledOnly.id, { renditions: scheduledOnly.media });
  const scheduled = await schedule(f, waiting.id, waiting.revision);
  await prepare(f, held.id, { renditions: held.media });
  await f.writer.withdraw(f.fence,
    { requestId: "old-withdrawal", actor: "owner", targetKind: "article", targetId: historical.id, reason: "fixture" });

  const db = new DatabaseSync(f.filename);
  const migrator = createMigrator(f.target, f.clock);
  try {
    // Reconstruct the preceding additive schema from real writer releases.
    db.exec("DROP TABLE IF EXISTS public_media_grant; DELETE FROM schema_migration WHERE version>11");
    db.prepare("UPDATE stored_object SET bytes=bytes+1 WHERE key=?").run(historical.media[1].objectKey);
    db.prepare("UPDATE stored_object SET created_at=? WHERE key=?").run(f.clock(), historical.media[2].objectKey);
    db.prepare("UPDATE image_use SET used_at=used_at+1 WHERE article_id=?").run(mismatched.id);
    const replacement = held.media[0];
    db.prepare("UPDATE rendition SET digest=?,object_key=?,url=? WHERE image_id=? AND role='thumb'")
      .run(replacement.digest, replacement.objectKey, replacement.url, "img-" + changed.id);
    // Match the reviewed manifest while breaking individual stored delivery bindings.
    const invalidImage = "img-" + invalidDelivery.id;
    db.prepare("UPDATE rendition SET delivery_origin=? WHERE image_id=? AND role='thumb'")
      .run("https://unrelated.example.org", invalidImage);
    db.prepare("UPDATE rendition SET url=? WHERE image_id=? AND role='portrait'")
      .run(invalidDelivery.media[1].url.replace("/portrait.webp", "/thumb.webp"), invalidImage);
    const pathOrigin = mediaOrigin + "/nested";
    db.prepare("UPDATE rendition SET delivery_origin=?,url=? WHERE image_id=? AND role='small-wide'")
      .run(pathOrigin, invalidDelivery.media[2].url.replace(mediaOrigin, pathOrigin), invalidImage);
    db.prepare("UPDATE rendition SET url=? WHERE image_id=? AND role='card-wide'")
      .run(invalidDelivery.media[3].url.replace(invalidDelivery.media[3].digest, invalidDelivery.media[0].digest), invalidImage);
    bindHistoricalImageReview(db, invalidDelivery.id);
    db.prepare(`INSERT INTO public_article (id,slug,category_id,release_seq,released_at,headline,perex,
      image,publisher,czech,original,translation_notice,delivery_verified)
      SELECT ?,?,category_id,100,released_at,headline,perex,?,publisher,czech,original,translation_notice,1
      FROM public_article WHERE id=?`)
      .run(held.id, held.id, JSON.stringify({ renditions: held.media }), mismatched.id);

    expect(await migrator.migrate()).toEqual({ from: 11, to: 12, applied: [12] });
    expect(await granted(f, historical.media[0])).toBe(historical.media[0].bytes);
    expect(await granted(f, historical.media[1])).toBeNull();
    expect(await granted(f, historical.media[2])).toBeNull();
    for (const entry of [changed, held, scheduledOnly, mismatched]) expect(await granted(f, entry.media[0])).toBeNull();
    expect(await granted(f, changed.media[1])).toBeNull();
    for (const rendition of invalidDelivery.media.slice(0, 4)) expect(await granted(f, rendition)).toBeNull();
    expect(await granted(f, invalidDelivery.media[4])).toBe(invalidDelivery.media[4].bytes);

    db.prepare("UPDATE stored_object SET bytes=bytes-1 WHERE key=?").run(historical.media[1].objectKey);
    expect(await migrator.migrate()).toEqual({ from: 12, to: 12, applied: [] });
    expect(await granted(f, historical.media[1])).toBeNull();
    await publish(f, waiting.id, scheduled.revision);
    expect(await granted(f, scheduledOnly.media[0])).toBe(scheduledOnly.media[0].bytes);
  } finally { db.close(); migrator.close(); }
});

it.each(["confirmed", "absent"] as const)("retires only the deleted physical key on %s and never revives its old grant", async kind => {
  const f = await fixture();
  await sources(f);
  const first = mediaRenditions("shared");
  const alternate = mediaRenditions("shared", "other");
  const [thumb, portrait] = first;
  const sameRoleOtherKey = alternate[0];
  for (const [id, renditions] of [["first", first], ["other", alternate], ["shared", first]] as const) {
    const article = await prepare(f, id, { renditions });
    const scheduled = await schedule(f, id, article.revision);
    await publish(f, id, scheduled.revision);
    f.advance(900_000);
  }
  await f.writer.withdraw(f.fence, { requestId: "withdraw-first", actor: "owner", targetKind: "article", targetId: "first", reason: "fixture" });
  expect(await f.reader.getArticle("first")).toBeNull();
  expect(await granted(f, thumb)).toBe(thumb.bytes);
  expect(await granted(f, sameRoleOtherKey)).toBe(sameRoleOtherKey.bytes);

  const db = new DatabaseSync(f.filename);
  try {
    const deletion = { id: "old-thumb-delete", period: "nov", kind: "delete", key: thumb.objectKey } as const;
    await f.writer.observeQuota(f.fence, observation(f.clock()));
    await expect(f.writer.reserveObject(f.fence, deletion)).rejects.toThrow(/references/);
    const removeReference = db.prepare("DELETE FROM rendition WHERE image_id=? AND role='thumb'");
    removeReference.run("img-first");
    await expect(f.writer.reserveObject(f.fence, deletion)).rejects.toThrow(/references/);
    await f.writer.withdraw(f.fence, { requestId: "withdraw-shared", actor: "owner", targetKind: "article", targetId: "shared", reason: "fixture" });
    removeReference.run("img-shared");
    expect(await granted(f, thumb)).toBe(thumb.bytes);
    await expect(f.writer.reserveObject(f.fence, deletion)).rejects.toThrow(/grace/);

    db.prepare("UPDATE stored_object SET created_at=? WHERE key=?").run(f.clock() - 7 * 86_400_000, thumb.objectKey);
    db.prepare("INSERT INTO backup_run (id,revision,started_at) VALUES ('keep-thumb',0,?)").run(f.clock());
    db.prepare("INSERT INTO backup_object_pin VALUES ('keep-thumb',?)").run(thumb.objectKey);
    await expect(f.writer.reserveObject(f.fence, deletion)).rejects.toThrow(/references/);
    db.exec("DELETE FROM backup_object_pin");
    await f.writer.reserveObject(f.fence, deletion);
    expect(await granted(f, thumb)).toBeNull();
    await f.writer.settleObject(f.fence, deletion.id, { kind: "unknown" });
    expect(db.prepare("SELECT 1 FROM public_media_grant WHERE object_key=?").get(thumb.objectKey)).toBeDefined();
    db.exec(`CREATE TRIGGER stop_grant_retirement BEFORE DELETE ON public_media_grant
      BEGIN SELECT RAISE(ABORT,'fixture retirement failure'); END`);
    await expect(f.writer.settleObject(f.fence, deletion.id, { kind })).rejects.toThrow(/fixture retirement failure/);
    expect(db.prepare("SELECT state FROM stored_object WHERE key=?").get(thumb.objectKey)?.state).toBe("deleting");
    expect(db.prepare("SELECT status FROM object_operation WHERE id=?").get(deletion.id)?.status).toBe("unknown");
    db.exec("DROP TRIGGER stop_grant_retirement");
    await f.writer.settleObject(f.fence, deletion.id, { kind });
    expect(db.prepare("SELECT 1 FROM public_media_grant WHERE object_key=?").get(thumb.objectKey)).toBeUndefined();
    expect(await granted(f, sameRoleOtherKey)).toBe(sameRoleOtherKey.bytes);
    expect(await granted(f, portrait)).toBe(portrait.bytes);
    expect(await f.reader.getArticle("other")).not.toBeNull();

    const reupload = { id: "reupload-thumb", period: "nov", kind: "put", key: thumb.objectKey, digest: thumb.digest, bytes: thumb.bytes } as const;
    expect(await f.writer.reserveObject(f.fence, reupload)).toMatchObject({ created: true });
    await f.writer.settleObject(f.fence, reupload.id, { kind: "confirmed" });
    const newArticle = await prepare(f, "new-held", { renditions: first });
    expect(await granted(f, thumb)).toBeNull();
    expect(await granted(f, sameRoleOtherKey)).toBe(sameRoleOtherKey.bytes);
    const newRelease = await schedule(f, newArticle.id, newArticle.revision);
    await publish(f, newArticle.id, newRelease.revision);
    expect(await granted(f, thumb)).toBe(thumb.bytes);
    await f.writer.settleObject(f.fence, deletion.id, { kind });
    expect(await granted(f, thumb)).toBe(thumb.bytes);
  } finally { db.close(); }
});

it("withdraws one publisher across independent link sources and preserves the other publisher", async () => {
  const f = await fixture(2 * 3_600_000);
  await sources(f);
  for (const [id, sourceId, publisherId] of [["one", "link-one", "p"], ["two", "link-two", "p"], ["three", "link-one", "q"]]) {
    const a = await prepare(f, id, { sourceId, publisherId });
    const scheduled = await schedule(f, id, a.revision);
    await publish(f, id, scheduled.revision);
    if (id !== "three") f.advance(900_000);
  }
  f.advance(1_800_000);
  await f.writer.featureHour(f.fence);
  const oldState = await f.reader.getState();
  const intent = { requestId: "req-1", actor: "owner", targetKind: "publisher" as const, targetId: "p", reason: "fixture" };
  const receipt = await f.writer.withdraw(f.fence, intent);
  expect(receipt.affectedArticles).toBe(2);
  expect(await f.writer.withdraw(f.fence, intent)).toEqual(receipt);
  await expect(f.writer.withdraw(f.fence, { ...intent, targetId: "q" })).rejects.toThrow(/idempotency/i);
  expect(await f.reader.getArticle("one")).toBeNull();
  expect(await f.reader.getArticle("two")).toBeNull();
  expect(await f.reader.getArticle("three")).not.toBeNull();
  expect((await f.reader.getFeatures(f.clock())).map(card => card.id)).toEqual(["three"]);
  expect(await f.reader.getChange(receipt.eventId)).toMatchObject({ kind: "publisher-off", slugs: [] });
  await expect(f.reader.scanCards({ limit: 1, expectedVisibility: oldState })).rejects.toMatchObject({ status: 409 });
  await expect(f.writer.upsertItem(f.fence, "link-two", item("rediscovered"))).rejects.toThrow(/disabled/i);
});

it("retains unknown PUT liabilities and refuses over-cap or stale reservations", async () => {
  const f = await fixture();
  await f.writer.observeQuota(f.fence, observation(day, 100));
  const operation = { id: "upload", period: "nov", kind: "put" as const, key: "bucket/key.webp", bytes: 80, digest: sha("media") };
  expect(await f.writer.reserveObject(f.fence, operation)).toMatchObject({ created: true });
  expect(await f.writer.reserveObject(f.fence, operation)).toMatchObject({ created: false });
  await f.writer.settleObject(f.fence, operation.id, { kind: "unknown" });
  await expect(f.writer.reserveObject(f.fence, { ...operation, id: "retry", key: "bucket/other.webp", bytes: 21 })).rejects.toThrow(/capacity/i);
  expect(await f.writer.getQuotaBalance("nov")).toMatchObject({ reservedPutBytes: 80, usedA: 1 });
  await f.writer.settleObject(f.fence, operation.id, { kind: "confirmed" });
  expect(await f.writer.getQuotaBalance("nov")).toMatchObject({ knownPhysicalBytes: 80, reservedPutBytes: 0 });
  f.advance(31_000);
  await expect(f.writer.reserveObject(f.fence, { ...operation, id: "late", bytes: 1 })).rejects.toThrow(/stale/i);
});

it("serializes near-cap usage reservations, carries unknowns, and settles charged windows once", async () => {
  const f = await fixture();
  const { createWriter } = await import("../../lib/db/writer");
  const concurrent = createWriter(f.target, { clock: f.clock });
  closes.push(() => concurrent.close());
  const reservation = { requestId: "attempt-1", logicalWorkId: "work", purpose: "summary", model: "recorded",
    priceVersion: "v1", maxInputTokens: 1000, maxOutputTokens: 100, otherBillableUnits: 0,
    boundMicroUsd: 300_000, possibleChargedDays: ["2026-11-29", "2026-12-01"] };
  const results = await Promise.allSettled([
    f.writer.reserveUsage(f.fence, reservation),
    concurrent.reserveUsage(f.fence, { ...reservation, requestId: "attempt-2" }),
  ]);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  const requestId = results[0].status === "fulfilled" ? "attempt-1" : "attempt-2";
  expect(await f.writer.reserveUsage(f.fence, { ...reservation, requestId })).toMatchObject({ created: false });
  await f.writer.settleUsage(f.fence, requestId, { kind: "unknown" });
  expect(await f.writer.getCostBalance("2026-11")).toMatchObject({ reserved: 300000, unknown: 300000 });
  const receipt = { kind: "confirmed" as const, chargedDay: "2026-12-01", inputTokens: 900,
    cachedTokens: 30, outputTokens: 80, actualOtherBillableUnits: 0, actualMicroUsd: 200000, evidence: "recorded-provider-receipt" };
  const settled = await f.writer.settleUsage(f.fence, requestId, receipt);
  expect(await f.writer.settleUsage(f.fence, requestId, receipt)).toEqual(settled);
  expect(await f.writer.getCostBalance("2026-11")).toMatchObject({ reserved: 0, unknown: 0, confirmed: 0 });
  expect(await f.writer.getCostBalance("2026-12")).toMatchObject({ reserved: 0, unknown: 0, confirmed: 200000 });
});

it("changes incarnation on a restore and invalidates cursors and mutation fences from old authority", async () => {
  const f = await fixture();
  const old = await f.reader.getState();
  const next = await f.writer.beginRestoredIncarnation(f.fence);
  expect(next.incarnation).not.toBe(old.incarnation);
  expect(next).toEqual({ ...old, incarnation: next.incarnation });
  await expect(f.writer.upsertItem(f.fence, "x", item("old"))).rejects.toThrow(/fence/i);
  await expect(f.reader.scanCards({ limit: 1, expectedVisibility: old })).rejects.toMatchObject({ status: 409 });
  expect(await f.reader.getState()).toEqual(next);
  expect(await f.writer.getCostBalance("2026-11")).toMatchObject({ frozen: true });
});

it("persists a single article fetch reservation and holds an ambiguous receipt", async () => {
  const f = await fixture();
  await sources(f);
  expect((await f.writer.listDueSources(day)).map(x => x.id)).toEqual(["link-one", "link-two"]);
  const original = await f.writer.upsertItem(f.fence, "link-one", item("fetch-once"));
  expect(await f.writer.findRecentClusters(day, 10)).toMatchObject([{ id: original.clusterId }]);
  expect(await f.writer.listStageItems("discovered", day)).toMatchObject([{ id: original.id }]);
  const screened = await f.writer.commitStage(f.fence, { itemId: original.id, expectedStage: original.stage,
    expectedRevision: original.revision, inputDigest: original.inputDigest, result: { kind: "prefilter", decision: "pass" } });
  const approved = await f.writer.commitStage(f.fence, { itemId: screened.id, expectedStage: screened.stage,
    expectedRevision: screened.revision, inputDigest: screened.inputDigest,
    result: { kind: "summary", review: review("fetch-summary") } });
  const reservation = await f.writer.reserveArticleFetch(f.fence, approved);
  expect(await f.writer.reserveArticleFetch(f.fence, approved)).toEqual({ ...reservation, created: false });
  expect(await f.writer.finishArticleFetch(f.fence, reservation.id, { kind: "unknown", reason: "timeout" })).toMatchObject({ status: "unknown" });
  expect(await f.writer.getItemState(approved.id)).toMatchObject({ stage: "held" });
  expect(await f.writer.getCurrentExtraction(approved.id, approved.inputDigest)).toBeNull();
  await expect(f.writer.reserveArticleFetch(f.fence, approved)).rejects.toThrow(/stale/i);
});

it("publishes only approved fit jokes and withdraws a disabled joke source from pinned pools", async () => {
  const f = await fixture();
  await sources(f);
  const text = "To je ale překvapení!";
  const input = { id: "j", sourceId: "jokes", itemKey: "card", attributionUrl: "https://jokes.example.org/j",
    label: "Zdroj", text, digest: sha(text), canonicalDigest: sha(text.toLowerCase()),
    similaritySignature: "je ale překvapení", provenance: "fixture", fitRulesVersion: "1", fit: "pass" as const };
  expect(await f.writer.putJoke(f.fence, input)).toEqual({ id: "j", created: true });
  expect(await f.writer.putJoke(f.fence, { ...input, id: "duplicate", itemKey: "alias" })).toEqual({ id: "j", created: false });
  const bucket = Math.floor(day / 600_000);
  const pool = { activationBucket: bucket, algorithmVersion: "v1", checkpoint: [], jokeIds: ["j"] };
  await expect(f.writer.createJokePool(f.fence, pool)).rejects.toThrow(/approved/);
  expect(await f.writer.reviewJoke(f.fence, "j", input.digest, review("joke-r"))).toMatchObject({ state: "approved" });
  expect(await f.writer.listApprovedJokes()).toMatchObject([{ id: "j", text }]);
  expect(await f.writer.createJokePool(f.fence, pool)).toMatchObject({ revision: 1 });
  expect(await f.reader.getJokePool(bucket)).toMatchObject({ revision: 1, members: [{ id: "j", text }] });
  await f.writer.withdraw(f.fence, { requestId: "off-jokes", actor: "operator", targetKind: "source", targetId: "jokes", reason: "fixture" });
  expect(await f.reader.getJokePool(bucket, 1)).toMatchObject({ revision: 1, members: [] });
});

it("leases renew, finish once, and refresh retries use compare-and-swap", async () => {
  const f = await fixture();
  expect(await f.writer.heartbeat(f.fence, 120_000)).toBe(day + 120_000);
  await sources(f);
  const event = (await f.writer.listRefresh(day))[0];
  expect(await f.writer.finishRefresh(f.fence, event.id, 0, day + 5000)).toBe(true);
  expect((await f.writer.listRefresh(day)).some(e => e.id === event.id)).toBe(false);
  await expect(f.writer.finishRefresh(f.fence, event.id, 0)).rejects.toThrow(/stale/i);
  await f.writer.finishRefresh(f.fence, event.id, 1);
  await f.writer.finishClaim(f.fence, "success", 0);
  expect(await f.writer.claim({ job: "cycle", owner: "worker", dueAt: day, ttlMs: 3000 })).toBeNull();
});

it("activates a staged source and skips a disabled publisher during a shared link poll", async () => {
  const f = await fixture();
  await sources(f);
  const staged = { id: "staged", kind: "link" as const, adapterKey: "staged", adapterVersion: "v1",
    url: "https://example.org/staged", language: "cs", attribution: "staged", revision: 1 };
  await f.writer.putSource(staged);
  expect((await f.writer.listDueSources(day)).some(s => s.id === "staged")).toBe(false);
  await f.writer.putSource({ ...staged, enabled: true, revision: 2 });
  expect((await f.writer.listDueSources(day)).some(s => s.id === "staged")).toBe(true);
  await f.writer.withdraw(f.fence, { requestId: "p-off", actor: "owner", targetKind: "publisher", targetId: "p", reason: "editorial" });
  expect(await f.writer.commitPoll(f.fence, { sourceId: "link-one", expectedWatermark: 0, nextDueAt: day,
    result: { kind: "items", items: [item("blocked", "p"), item("accepted", "q")] } })).toMatchObject({ watermark: 1 });
  expect(await f.writer.getPollState("link-one")).toMatchObject({ watermark: 1 });
  expect((await f.writer.listStageItems("discovered", day)).map(i => i.id)).toEqual(["accepted"]);
});

it("charges every post-observation operation when provider counters remain stale", async () => {
  const f = await fixture();
  const quota = { ...observation(day), classALimit: 10, usedAUpperBound: 6, recoveryA: 1 };
  await f.writer.observeQuota(f.fence, quota);
  await f.writer.reserveObject(f.fence, { id: "list1", period: "nov", kind: "list", key: "bucket/pages" });
  await f.writer.reserveObject(f.fence, { id: "list2", period: "nov", kind: "list", key: "bucket/pages" });
  f.advance(1);
  await f.writer.observeQuota(f.fence, { ...quota, measuredAt: f.clock() });
  await f.writer.reserveObject(f.fence, { id: "list3", period: "nov", kind: "list", key: "bucket/pages" });
  await expect(f.writer.reserveObject(f.fence, { id: "list4", period: "nov", kind: "list", key: "bucket/pages" }))
    .rejects.toThrow(/allocation/);
  await expect(f.writer.reserveRecoveryObject(f.fence, { id: "recovery", period: "nov", kind: "list", key: "bucket/pages" }))
    .resolves.toMatchObject({ created: true });
});

it("checks the combined projected live manifest before reserving a PUT", async () => {
  const f = await fixture();
  await f.writer.observeQuota(f.fence, observation(day));
  await expect(f.writer.reserveObject(f.fence, { id: "near-live", period: "nov", kind: "put",
    key: "bucket/new", digest: sha("data"), bytes: 1, prospectiveLive: [{ key: "bucket/large", bytes: 7_000_000_000 }] }))
    .rejects.toThrow(/live media capacity/i);
  expect(await f.writer.getQuotaBalance("nov")).toMatchObject({ reservedPutBytes: 0, usedA: 0 });
});

it("replays post-snapshot withdrawal and unknown liabilities before making a restored identity public", async () => {
  const f = await fixture();
  await sources(f);
  const article = await prepare(f, "restore-story");
  const scheduled = await schedule(f, "restore-story", article.revision);
  await publish(f, "restore-story", scheduled.revision);
  expect(await f.writer.listDue(day)).toEqual([]);
  expect(await f.writer.recentImageUses(day)).toMatchObject([{ imageId: "img-restore-story" }]);
  expect(await f.writer.projectedLiveBytes("img-restore-story")).toBe(20);
  expect(await f.reader.getCategory("vesmir")).toMatchObject({ id: "sub", parentId: "root" });
  expect((await f.reader.listCategories()).map(c => c.id)).toEqual(["root","sub"]);
  const old = await f.reader.getState();
  const usage = { requestId: "after-snapshot", logicalWorkId: "work", purpose: "summary", model: "recorded",
    priceVersion: "v1", maxInputTokens: 100, maxOutputTokens: 100, otherBillableUnits: 0,
    boundMicroUsd: 999, possibleChargedDays: ["2026-11-29"] };
  const next = await f.writer.beginRestoredIncarnation(f.fence, {
    withdrawals: [
      { requestId: "restore-p-off", actor: "operator", targetKind: "publisher", targetId: "p", reason: "fixture" },
      { requestId: "late-p-off", actor: "operator", targetKind: "publisher", targetId: "later", reason: "post-snapshot source" },
    ],
    unknownUsage: [{ at: day, attempt: usage }],
    unknownObjects: [{ at: day, attempt: { id: "lost-put", period: "nov", kind: "put", key: "bucket/lost", digest: sha("lost"), bytes: 70 } }],
  });
  expect(next.incarnation).not.toBe(old.incarnation);
  expect(await f.reader.getArticle("restore-story")).toBeNull();
  expect(await f.writer.getCostBalance("2026-11")).toMatchObject({ frozen: true, unknown: 999 });
  expect(await f.writer.getQuotaBalance("nov")).toMatchObject({ frozen: true, reservedPutBytes: 70, knownPhysicalBytes: 20 });
  await expect(f.writer.putPublisher({ id: "later", name: "Later", domain: "later.example.org", language: "cs", enabled: true, revision: 1 }))
    .rejects.toThrow(/reinstatement/);
});

it("cannot release the next prepared article within the persisted 15 minute interval", async () => {
  const f = await fixture();
  await sources(f);
  for (const id of ["first-gap", "second-gap"]) {
    const a = await prepare(f, id);
    await schedule(f, id, a.revision);
  }
  await publish(f, "first-gap", 1);
  await expect(publish(f, "second-gap", 1)).rejects.toThrow(/interval/i);
  expect(await f.reader.getArticle("second-gap")).toBeNull();
  expect(await f.writer.holdArticle(f.fence, { articleId: "second-gap", expectedRevision: 1, reason: "defer for review" }))
    .toMatchObject({ state: "held", revision: 2 });
  expect(await f.writer.listDue(day)).toEqual([]);
});

it("retains a confirmed cost above its bound and freezes future billing admission", async () => {
  const f = await fixture();
  const reservation = { requestId: "large-actual", logicalWorkId: "work", purpose: "full", model: "recorded",
    priceVersion: "v1", maxInputTokens: 10, maxOutputTokens: 10, otherBillableUnits: 0,
    boundMicroUsd: 900, possibleChargedDays: ["2026-11-29"] };
  await f.writer.reserveUsage(f.fence, reservation);
  await f.writer.settleUsage(f.fence, reservation.requestId, { kind: "confirmed", chargedDay: "2026-11-29",
    inputTokens: 10, cachedTokens: 0, outputTokens: 10, actualOtherBillableUnits: 0, actualMicroUsd: 901, evidence: "provider-recorded" });
  expect(await f.writer.getCostBalance("2026-11")).toMatchObject({ confirmed: 901, reserved: 0, frozen: true });
  await expect(f.writer.reserveUsage(f.fence, { ...reservation, requestId: "must-not-dispatch" })).rejects.toThrow(/budget/i);
});


it("authorizes compatible in-flight PUT/COPY attempts but rejects different bytes or digests before dispatch", async () => {
  const f = await fixture();
  const { createWriter } = await import("../../lib/db/writer");
  const second = createWriter(f.target, { clock: f.clock });
  closes.push(() => second.close());
  await f.writer.observeQuota(f.fence, observation(day, 1000));
  const put = { id: "put", period: "nov", kind: "put" as const, key: "bucket/collision.webp", bytes: 80, digest: sha("first") };
  const copy = { ...put, id: "copy", kind: "copy" as const };
  const competing = await Promise.allSettled([
    f.writer.reserveObject(f.fence, put),
    second.reserveObject(f.fence, { ...copy, id: "different-digest", digest: sha("different") }),
  ]);
  expect(competing[0]).toMatchObject({ status: "fulfilled", value: { created: true } });
  expect(competing[1]).toMatchObject({ status: "rejected", reason: { message: expect.stringMatching(/pending.*metadata/i) } });
  await f.writer.settleObject(f.fence, put.id, { kind: "unknown" });
  await expect(second.reserveObject(f.fence, { ...copy, id: "different-size", bytes: 81 }))
    .rejects.toThrow(/pending.*metadata/i);
  const compatible = await Promise.all([
    second.reserveObject(f.fence, copy),
    f.writer.reserveObject(f.fence, { ...put, id: "same-metadata" }),
  ]);
  expect(compatible).toMatchObject([{ created: true }, { created: true }]);
  await expect(f.writer.reserveObject(f.fence, put)).resolves.toMatchObject({ created: false, status: "unknown" });
  expect(await second.getQuotaBalance("nov")).toMatchObject({ reservedPutBytes: 240, usedA: 3 });
  await second.settleObject(f.fence, copy.id, { kind: "confirmed" });
  expect(await f.writer.getQuotaBalance("nov")).toMatchObject({ knownPhysicalBytes: 80, reservedPutBytes: 160, usedA: 3 });
});

it("restores surviving publication across an adapter revision while replaying a separate withdrawal", async () => {
  const f = await fixture();
  await sources(f);
  const survivingMedia = mediaRenditions("older-adapter");
  const withdrawnMedia = mediaRenditions("withdraw-on-restore");
  const older = await prepare(f, "older-adapter", { language: "en", renditions: survivingMedia });
  await publish(f, older.id, (await schedule(f, older.id, older.revision)).revision);
  f.advance(900_000);
  const withdrawn = await prepare(f, "withdraw-on-restore", { sourceId: "link-two", publisherId: "q", renditions: withdrawnMedia });
  await publish(f, withdrawn.id, (await schedule(f, withdrawn.id, withdrawn.revision)).revision);
  const held = await prepare(f, "held-on-restore");
  await f.writer.putSource({ id: "link-one", kind: "link", adapterKey: "link-one", adapterVersion: "v2",
    url: "https://link-one.example.org/feed", language: "cs", attribution: "link-one", enabled: true, revision: 2 });
  await expect(schedule(f, held.id, held.revision)).rejects.toThrow(/adapter|provenance/);
  const oldArticle = await f.reader.getArticle(older.id);
  const before = await f.reader.getState();
  const next = await f.writer.beginRestoredIncarnation(f.fence, {
    withdrawals: [{ requestId: "cutover-off", actor: "operator", targetKind: "publisher", targetId: "q", reason: "fixture" }],
  });
  expect(next.incarnation).not.toBe(before.incarnation);
  expect(await f.reader.getArticle(older.id)).toEqual(oldArticle);
  expect(await f.reader.getArticle(withdrawn.id)).toBeNull();
  expect(await f.reader.getArticle(held.id)).toBeNull();
  for (const rendition of [...survivingMedia, ...withdrawnMedia]) expect(await granted(f, rendition)).toBe(rendition.bytes);
});

it("rejects a translation crossed with another extraction, review or evaluated payload", async () => {
  const f = await fixture();
  await sources(f);
  for (const [suffix, amendTranslation] of [
    ["extract-id", (t: NonNullable<ArticlePreparation["translation"]>) => { t.extractionId = "another-extraction"; }],
    ["extract-digest", (t: NonNullable<ArticlePreparation["translation"]>) => { t.extractionDigest = sha("another-extraction"); }],
    ["review", (t: NonNullable<ArticlePreparation["translation"]>) => { t.fullReviewId = "earlier-full-review"; }],
    ["payload", (t: NonNullable<ArticlePreparation["translation"]>) => { t.paragraphs[0] = "Text z jiného hodnocení."; }],
  ] as const) {
    await expect(prepare(f, `crossed-${suffix}`, { language: "en", amendTranslation })).rejects.toThrow(/fidelity evidence/i);
    expect(await f.reader.getArticle(`crossed-${suffix}`)).toBeNull();
  }
});

it("requires a confirmed fidelity attempt bound to the exact translation evidence", async () => {
  const f = await fixture();
  await sources(f);
  for (const evidence of ["unknown", "unrelated-purpose", "different-payload", "verified"] as const) {
    const promise = prepare(f, `fidelity-${evidence}`, { language: "en", async amendTranslation(translation) {
      const id = `usage-${evidence}`;
      await f.writer.reserveUsage(f.fence, {
        requestId: id, logicalWorkId: id, model: "recorded", priceVersion: "v1", purpose: evidence === "unrelated-purpose" ? "full" : "fidelity",
        evidenceDigest: evidence === "different-payload" ? sha("different") : translation.fidelityDigest,
        maxInputTokens: 10, maxOutputTokens: 10, otherBillableUnits: 0, boundMicroUsd: 500, possibleChargedDays: ["2026-11-29"],
      });
      await f.writer.settleUsage(f.fence, id, evidence === "unknown" ? { kind: "unknown" } : {
        kind: "confirmed", chargedDay: "2026-11-29", inputTokens: 10, cachedTokens: 0,
        outputTokens: 8, actualOtherBillableUnits: 0, actualMicroUsd: 300, evidence: "recorded-provider",
      });
      translation.escalationUsageId = id;
    } });
    if (evidence === "verified") {
      const a = await promise;
      await publish(f, a.id, (await schedule(f, a.id, a.revision)).revision);
      expect(await f.reader.getArticle(a.id)).toMatchObject({ original: { language: "en" } });
    } else {
      await expect(promise).rejects.toThrow(/fidelity receipt/i);
    }
  }
});

it("accepts only the canonical rendition on the configured delivery handler", async () => {
  const f = await fixture();
  await sources(f);
  await expect(prepare(f, "signed-url", {
    renditionUrl: `${mediaOrigin}/${sha("shared")}/thumb.webp?fixture_signature=synthetic`,
  })).rejects.toThrow(/delivery URL/i);
  await expect(prepare(f, "other-origin", {
    renditionUrl: `https://publisher.example.org/${sha("shared")}/thumb.webp`,
  })).rejects.toThrow(/delivery URL/i);
  const a = await prepare(f, "stable-delivery");
  await publish(f, a.id, (await schedule(f, a.id, a.revision)).revision);
  const projection = await f.reader.getArticle(a.id);
  expect(projection?.image.renditions.map(r => r.url)).toEqual(
    [...renditionRoles].sort().map(role => `${mediaOrigin}/${sha("shared")}/${role}.webp`),
  );
});

it("retains unknown liability for missing non-token units and freezes on confirmed unit overrun", async () => {
  const f = await fixture();
  await f.writer.reserveUsage(f.fence, {
    requestId: "non-token-overrun", logicalWorkId: "work", purpose: "image", model: "recorded", priceVersion: "v1",
    maxInputTokens: 10, maxOutputTokens: 10, otherBillableUnits: 4, boundMicroUsd: 1000, possibleChargedDays: ["2026-11-29"],
  });
  const confirmed = { kind: "confirmed" as const, chargedDay: "2026-11-29", inputTokens: 10, cachedTokens: 0,
    outputTokens: 10, actualOtherBillableUnits: null, actualMicroUsd: 300, evidence: "recorded-provider" };
  await expect(f.writer.settleUsage(f.fence, "non-token-overrun", confirmed)).resolves.toMatchObject({ status: "unknown" });
  expect(await f.writer.getCostBalance("2026-11")).toMatchObject({ reserved: 1000, unknown: 1000, confirmed: 0, frozen: false });
  const receipt = { ...confirmed, actualOtherBillableUnits: 5 };
  await expect(f.writer.settleUsage(f.fence, "non-token-overrun", receipt)).resolves.toMatchObject({ status: "confirmed" });
  expect(await f.writer.getCostBalance("2026-11")).toMatchObject({ reserved: 0, unknown: 0, confirmed: 300, frozen: true });
  await expect(f.writer.settleUsage(f.fence, "non-token-overrun", { ...receipt, actualOtherBillableUnits: 4 }))
    .rejects.toThrow(/idempotency/i);
  const db = new DatabaseSync(f.filename, { readOnly: true });
  try { expect(db.prepare("SELECT actual_other FROM llm_usage").get()?.actual_other).toBe(5); }
  finally { db.close(); }
});


it("rechecks frozen translation evidence after scheduling", async () => {
  const f = await fixture();
  await sources(f);
  const a = await prepare(f, "changed-pair", { language: "en" });
  const scheduled = await schedule(f, a.id, a.revision);
  const db = new DatabaseSync(f.filename);
  try {
    db.prepare("UPDATE article_version SET headline=? WHERE article_id=? AND role='translation'").run("Přepsaný text", a.id);
  } finally { db.close(); }
  await expect(publish(f, a.id, scheduled.revision)).rejects.toThrow(/fidelity evidence/i);
  expect(await f.reader.getArticle(a.id)).toBeNull();
});

it("restores a real v2 database without backfilling grants from its unverified delivery URLs", async () => {
  const f = await fixture(2 * 3_600_000);
  await sources(f);
  const { createWriter, computeTranslationEvidenceDigest } = await import("../../lib/db/writer");
  const { createReader } = await import("../../lib/db/reader");
  const foreignMedia = mediaRenditions("legacy-foreign");
  const nativeMedia = mediaRenditions("legacy-native");
  const foreign = await prepare(f, "legacy-foreign", { language: "en", renditions: foreignMedia, amendTranslation(translation) {
    translation.paragraphs[0] = "Údaj z jiného příběhu.";
    translation.fidelityDigest = computeTranslationEvidenceDigest(translation);
  } });
  await publish(f, foreign.id, (await schedule(f, foreign.id, foreign.revision)).revision);
  f.advance(900_000);
  const native = await prepare(f, "legacy-native", { renditions: nativeMedia });
  await publish(f, native.id, (await schedule(f, native.id, native.revision)).revision);
  f.advance(2_700_000);
  await f.writer.featureHour(f.fence, f.clock(), [native.id, foreign.id]);
  const nativeProjection = await f.reader.getArticle(native.id);

  // Backfill the exact v2 schema with the columns available at that version. No v3 evidence is copied.
  const target = { kind: "local" as const, filename: join(f.filename, "..", "v2.sqlite") };
  const migrator = createMigrator(target, f.clock);
  closes.push(() => migrator.close());
  await migrator.migrate(2);
  const legacy = new DatabaseSync(target.filename);
  try {
    legacy.prepare("ATTACH DATABASE ? AS fixture").run(f.filename);
    legacy.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys=ON");
    const tables = legacy.prepare("SELECT name FROM main.sqlite_schema WHERE type='table' AND name<>'schema_migration'").all();
    for (const row of tables) {
      const name = String(row.name);
      const columns = legacy.prepare(`PRAGMA main.table_info(${name})`).all().map(column => String(column.name)).join(",");
      legacy.exec(`DELETE FROM main.${name}; INSERT INTO main.${name} (${columns}) SELECT ${columns} FROM fixture.${name}`);
    }
    // Schema 2 admitted this mutable external URL even though the object had unrelated local bytes.
    const mutableUrl = "https://legacy.example.org/latest.webp?v=fixture";
    legacy.prepare("UPDATE rendition SET url=? WHERE image_id=? AND role='thumb'").run(mutableUrl, "img-" + foreign.id);
    bindHistoricalImageReview(legacy, foreign.id);
    legacy.prepare(`UPDATE public_article SET image=json_set(image,(
        SELECT e.fullkey || '.url' FROM json_each(image,'$.renditions') e WHERE json_extract(e.value,'$.role')='thumb'
      ),?) WHERE id=?`).run(mutableUrl, foreign.id);
    legacy.exec("COMMIT");
    expect(legacy.prepare("SELECT json_extract(czech,'$.paragraphs[0]') AS paragraph FROM public_article WHERE id=?")
      .get(foreign.id)?.paragraph).toBe("Údaj z jiného příběhu.");
  } finally { legacy.close(); }

  expect(await migrator.migrate()).toEqual({ from: 2, to: 12, applied: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
  const writer = createWriter(target, { clock: f.clock, mediaDeliveryOrigin: mediaOrigin });
  const reader = createReader(target);
  closes.push(() => reader.close(), () => writer.close());
  expect(await reader.getArticle(foreign.id)).toBeNull();
  const quarantined = new DatabaseSync(target.filename, { readOnly: true });
  try {
    expect(quarantined.prepare("SELECT delivery_verified FROM public_article WHERE id=?").get(foreign.id))
      .toMatchObject({ delivery_verified: 0 });
    expect(quarantined.prepare("SELECT delivery_origin FROM rendition WHERE image_id=? AND role='thumb'").get("img-" + native.id))
      .toMatchObject({ delivery_origin: null });
  } finally { quarantined.close(); }
  for (const rendition of [...foreignMedia, ...nativeMedia]) expect(await granted({ target }, rendition)).toBeNull();
  const fence = (await writer.claim({ job: "restore", owner: "operator", dueAt: f.clock(), ttlMs: 3_600_000 }))!;
  const wrong = createWriter(target, { clock: f.clock, mediaDeliveryOrigin: "https://wrong.example.org" });
  closes.push(() => wrong.close());
  await expect(wrong.beginRestoredIncarnation(fence)).rejects.toThrow(/delivery URL/i);
  await writer.beginRestoredIncarnation(fence);
  expect(await reader.getArticle(native.id)).toEqual(nativeProjection);
  expect(await reader.getArticle(foreign.id)).toBeNull();
  expect((await reader.scanCards({ limit: 100 })).cards.map(card => card.id)).toEqual([native.id]);
  expect((await reader.scanCards({ limit: 100, categoryId: "root" })).cards.map(card => card.id)).toEqual([native.id]);
  expect((await reader.getFeatures(f.clock())).map(card => card.id)).toEqual([native.id]);

  const restored = new DatabaseSync(target.filename, { readOnly: true });
  try {
    expect(restored.prepare("SELECT state,release_seq FROM article WHERE id=?").get(foreign.id))
      .toMatchObject({ state: "published", release_seq: 1 });
    expect(restored.prepare("SELECT json_extract(paragraphs,'$[0]') AS paragraph FROM article_version WHERE article_id=? AND role='translation'")
      .get(foreign.id)?.paragraph).toBe("Údaj z jiného příběhu.");
    for (const table of ["public_article", "public_category_member", "public_feature"]) {
      const key = table === "public_article" ? "id" : "article_id";
      expect(restored.prepare(`SELECT 1 FROM ${table} WHERE ${key}=?`).get(foreign.id)).toBeUndefined();
    }
  } finally { restored.close(); }
});

it("releases one story per fenced tick in due/ID order, holds stale policy, and keeps an hourly feature snapshot", async () => {
  const f = await fixture();
  await sources(f);
  for (const id of ["b", "a", "d"]) {
    const prepared = await prepare(f, id, { interest: id === "d" ? 4 : 3 });
    await schedule(f, id, prepared.revision);
  }
  expect(await f.writer.releaseDue(f.fence, "current-policy"))
    .toMatchObject({ status: "held", articleId: "a", reason: "stale-policy" });
  const initial = await f.writer.releaseDue(f.fence, "v1");
  expect(initial).toMatchObject({ status: "released", id: "b", releaseSeq: 1, nextDue: day + 900_000 });
  expect(await f.writer.releaseDue(f.fence, "v1")).toEqual({ status: "waiting", nextDue: day + 900_000 });
  expect(await f.writer.featureHour(f.fence, day)).toMatchObject({ created: true, ids: [] });
  f.advance(900_000);
  await f.writer.observeQuota(f.fence, observation(f.clock()));
  expect(await f.writer.releaseDue(f.fence, "v1")).toMatchObject({ status: "released", id: "d", releaseSeq: 2 });
  expect(await f.writer.featureHour(f.fence, day)).toMatchObject({ created: false, ids: [] });
  f.advance(2_700_000);
  const fence = (await f.writer.claim({ job: "cycle", owner: "worker", dueAt: f.clock(), ttlMs: 60_000 }))!;
  await expect(f.writer.releaseDue(f.fence, "v1")).rejects.toThrow(/fence/i);
  expect(await f.writer.featureHour(fence, f.clock())).toMatchObject({ created: true, ids: ["d", "b"] });
  expect((await f.reader.getFeatures(f.clock())).map(card => card.id)).toEqual(["d", "b"]);
});

it("requires the top full-review interest score and defers a second senior story until the next Prague opening", async () => {
  const f = await fixture();
  await sources(f);
  for (const id of ["a-low", "b-top", "c-top"]) {
    const prepared = await prepare(f, id, { interest: id === "a-low" ? 3 : 4, tags: ["seniors_pensions"] });
    await schedule(f, id, prepared.revision);
  }
  expect(await f.writer.releaseDue(f.fence, "v1"))
    .toMatchObject({ status: "held", articleId: "a-low", reason: "senior-interest" });
  expect(await f.writer.releaseDue(f.fence, "v1")).toMatchObject({ status: "released", id: "b-top" });
  f.advance(900_000);
  const nextDue = Date.UTC(2026, 10, 30, 5);
  expect(await f.writer.releaseDue(f.fence, "v1"))
    .toEqual({ status: "waiting", nextDue });
  expect((await f.writer.listDue(nextDue))[0]).toMatchObject({ id: "c-top", dueAt: nextDue });
  expect(await f.reader.getArticle("c-top")).toBeNull();
});

it("holds the window closed at 23:00, admits one release at 06:00 across fences, and recovers a stale media quota", async () => {
  const closed = Date.UTC(2026, 10, 29, 22);
  const open = Date.UTC(2026, 10, 30, 5);
  const f = await fixture(12 * 3_600_000, closed);
  await sources(f);
  for (const id of ["a", "b"]) {
    const prepared = await prepare(f, id);
    await schedule(f, id, prepared.revision);
  }
  expect(await f.writer.releaseDue(f.fence, "v1")).toEqual({ status: "waiting", nextDue: open });
  f.advance(open - closed);
  expect(await f.writer.releaseDue(f.fence, "v1"))
    .toEqual({ status: "waiting", reason: "media-capacity", nextDue: open + 15_000 });
  await f.writer.observeQuota(f.fence, observation(f.clock()));
  const fence2 = (await f.writer.claim({ job: "other-cycle", owner: "worker", dueAt: open, ttlMs: 60_000 }))!;
  const results = await Promise.all([f.writer.releaseDue(f.fence, "v1"), f.writer.releaseDue(fence2, "v1")]);
  expect(results).toEqual([
    { status: "released", id: "a", releaseSeq: 1, releasedAt: open, nextDue: open + 900_000 },
    { status: "waiting", nextDue: open + 900_000 },
  ]);
  expect(await f.reader.getArticle("b")).toBeNull();
});

it("ranks verified features by interest, image quality, category coverage and recent sequence", async () => {
  const f = await fixture(2 * 3_600_000);
  await sources(f);
  for (const candidate of [
    { id: "older", interest: 4, imageWidth: 1500 },
    { id: "different", interest: 3, categoryId: "root" },
    { id: "lower-quality", interest: 4 },
    { id: "newer", interest: 4, imageWidth: 1500 },
  ]) {
    const prepared = await prepare(f, candidate.id, candidate);
    await schedule(f, candidate.id, prepared.revision);
    await f.writer.releaseDue(f.fence, "v1");
    f.advance(900_000);
  }
  const result = await f.writer.featureHour(f.fence);
  expect(result.ids).toEqual(["newer", "different", "older"]);
  expect((await f.reader.readFeed({})).timeline.map(card => card.id)).toEqual(["lower-quality"]);
});

it("invalidates feed cursors after an actual restore with equal revision, visibility epoch and release head", async () => {
  const f = await fixture();
  await sources(f);
  for (const id of ["kept", "second"]) {
    const prepared = await prepare(f, id);
    await schedule(f, id, prepared.revision);
    await f.writer.releaseDue(f.fence, "v1");
    f.advance(900_000);
  }
  const first = await f.reader.readFeed({ limit: 1 });
  expect(first.nextCursor).toBeTruthy();
  const restored = await f.writer.beginRestoredIncarnation(f.fence);
  expect({ ...restored, incarnation: first.state.incarnation }).toEqual(first.state);
  expect(restored.incarnation).not.toBe(first.state.incarnation);
  await expect(f.reader.readFeed({ cursor: first.nextCursor! })).rejects.toMatchObject({ status: 409 });
  expect((await f.reader.readFeed({ limit: 2 })).timeline.map(card => card.id)).toEqual(["second", "kept"]);
});

it("enforces the Prague window and seniors rule on direct publication and keeps committed receipt replay", async () => {
  const closed = Date.UTC(2026, 10, 29, 22, 30);
  const late = await fixture(60_000, closed);
  await sources(late);
  const outside = await prepare(late, "outside", { interest: 3, tags: ["seniors_pensions"] });
  const lateSchedule = await schedule(late, outside.id, outside.revision);
  await expect(publish(late, outside.id, lateSchedule.revision)).rejects.toThrow(/release window/i);
  expect(await late.reader.getArticle(outside.id)).toBeNull();

  const f = await fixture(12 * 3_600_000);
  await sources(f);
  const low = await prepare(f, "senior-low", { interest: 3, fullReviewTags: ["seniors_pensions"] });
  await expect(publish(f, low.id, (await schedule(f, low.id, low.revision)).revision)).rejects.toThrow(/interest/i);
  const old = await prepare(f, "senior-first", { interest: 4, tags: ["seniors_pensions"] });
  const scheduled = await schedule(f, old.id, old.revision);
  const receipt = await publish(f, old.id, scheduled.revision);
  f.advance(900_000);
  const extra = await prepare(f, "senior-second", { interest: 4, fullReviewTags: ["seniors_pensions"] });
  const extraSchedule = await schedule(f, extra.id, extra.revision);
  await expect(f.writer.publishReady(f.fence, {
    articleId: extra.id, expectedRevision: extraSchedule.revision, policyVersion: "v1",
    dailyLimit: { tag: "other", utcStart: day, utcEnd: day + 3_600_000, max: 25 },
  })).rejects.toThrow(/senior.*daily/i);
  expect(await f.reader.getArticle(extra.id)).toBeNull();
  f.advance(closed - f.clock());
  expect(await publish(f, old.id, scheduled.revision)).toEqual(receipt);
});

it("keeps the last committed ranked snapshot across a late boundary, including empty replacements", async () => {
  const f = await fixture(18 * 3_600_000);
  await sources(f);
  for (const [id, interest] of [["first", 4], ["second", 3]] as const) {
    const item = await prepare(f, id, { interest });
    await publish(f, item.id, (await schedule(f, item.id, item.revision)).revision);
    f.advance(900_000);
  }
  await expect(f.writer.featureHour(f.fence, day, ["first"])).rejects.toThrow(/ranked order/i);
  f.advance(1_800_000);
  const hour = f.clock();
  await expect(f.writer.featureHour(f.fence, hour, ["second", "first"])).rejects.toThrow(/ranked order/i);
  expect(await f.writer.featureHour(f.fence, hour, ["first", "second"])).toMatchObject({ ids: ["first", "second"] });
  f.advance(3_599_999);
  const before = await f.reader.readFeed({ limit: 1 });
  f.advance(1);
  const late = await f.reader.readFeed({});
  expect(late.featureHour).toBe(hour);
  expect(late.featured.map(card => card.id)).toEqual(["first", "second"]);
  f.advance(7 * 60_000);
  expect(await f.writer.featureHour(f.fence)).toMatchObject({ ids: ["first", "second"] });
  expect((await f.reader.readFeed({})).featureHour).toBe(hour + 3_600_000);
  expect((await f.reader.readFeed({ cursor: before.nextCursor! })).featured).toEqual([]);
  f.advance(12 * 3_600_000);
  expect(await f.writer.featureHour(f.fence)).toMatchObject({ ids: [] });
  f.advance(3_600_000);
  expect((await f.reader.readFeed({})).featured).toEqual([]);
  expect((await f.reader.readFeed({})).featureHour).toBe(Math.floor(f.clock() / 3_600_000) * 3_600_000 - 3_600_000);
});

it("reclaims a waiting publication slot at its exact durable due time", async () => {
  const f = await fixture();
  await sources(f);
  for (const id of ["worker-a", "worker-b"]) {
    const item = await prepare(f, id);
    await schedule(f, id, item.revision);
  }
  const options = { writer: f.writer, clock: f.clock, policyVersion: "v1" };
  f.advance(1000);
  expect(await createPublicationWorker(options).tick()).toMatchObject({ release: { status: "released", id: "worker-a" } });
  f.advance(899_000);
  await f.writer.observeQuota(f.fence, observation(f.clock()));
  const nextDue = f.clock() + 1000;
  expect(await createPublicationWorker(options).tick()).toMatchObject({ release: { status: "waiting", nextDue } });
  expect(await createPublicationWorker(options).tick()).toEqual({ status: "skipped" });
  f.advance(999);
  expect(await createPublicationWorker(options).tick()).toEqual({ status: "skipped" });
  f.advance(1);
  expect(await createPublicationWorker(options).tick()).toMatchObject({ release: { status: "released", id: "worker-b" } });
  expect(await createPublicationWorker(options).tick()).toEqual({ status: "skipped" });
});

it("lets an empty slot re-enter for newly scheduled content and retry a stale media observation within the slot", async () => {
  const f = await fixture();
  await sources(f);
  const worker = createPublicationWorker({ writer: f.writer, clock: f.clock, policyVersion: "v1" });
  expect(await worker.tick()).toMatchObject({ release: { status: "waiting", nextDue: null } });
  expect(await worker.tick()).toEqual({ status: "skipped" });
  f.advance(3000);
  const item = await prepare(f, "recent");
  const dueAt = f.clock() + 30_000; // This equals the fixture quota expiry.
  await f.writer.schedule(f.fence, {
    articleId: item.id, expectedRevision: item.revision, policyVersion: "v1", dueAt,
  });
  expect(await worker.tick()).toMatchObject({ release: { status: "waiting", nextDue: dueAt } });
  f.advance(30_000);
  const nextDue = f.clock() + 15_000;
  expect(await worker.tick()).toMatchObject({ release: { status: "waiting", reason: "media-capacity", nextDue } });
  f.advance(15_000);
  await f.writer.observeQuota(f.fence, observation(f.clock()));
  expect(await worker.tick()).toMatchObject({ release: { status: "released", id: item.id } });
});

it("wakes a deferred slot when a newly scheduled story becomes due before the prior queue head", async () => {
  const f = await fixture();
  await sources(f);
  const worker = createPublicationWorker({ writer: f.writer, clock: f.clock, policyVersion: "v1" });
  const future = await prepare(f, "future");
  await f.writer.schedule(f.fence, {
    articleId: future.id, expectedRevision: future.revision, policyVersion: "v1", dueAt: day + 600_000,
  });
  expect(await worker.tick()).toMatchObject({ release: { status: "waiting", nextDue: day + 600_000 } });
  f.advance(1500);
  expect(await worker.tick()).toEqual({ status: "skipped" });
  const fresh = await prepare(f, "newly-due");
  await schedule(f, fresh.id, fresh.revision);
  expect(await worker.tick()).toMatchObject({ release: { status: "released", id: fresh.id } });
});
