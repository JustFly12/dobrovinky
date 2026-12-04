import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import sharp from "sharp";
import { expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";
import { createWriter } from "../../lib/db/writer";
import { fingerprintRaster } from "../../lib/images/raster";
import { parseFeed } from "../../lib/ingestion/feed";
import { sha256 } from "../../lib/ingestion/discovery";
import { createSafeFetch, type Dispatch } from "../../lib/ingestion/fetch";
import { imageFetchScope, pilots, uploadedLinkSource } from "../../lib/ingestion/sources";
import { createNewsWorker } from "../../worker/editorial/cycle";
import { createEditorialModel } from "../../worker/editorial/model";
import { createLocalMediaStore } from "../../worker/images/local-store";
import { createIngestion, seedSources } from "../../worker/ingestion/cycle";
import { baseStories, bucket, categoryHold, czechEdition, deliveryOrigin, englishParagraphs, firstSlot, foreign,
  incomplete, mit, native, newMitStory, period, publisherPage, recordings, reducedFeed, rejected, slotMs }
  from "./fixtures/t501-replay";
import { verifyMobile, type Article } from "./fixtures/t501-replay-mobile";
import { loadRecordedWindow } from "./fixtures/t501-window";

type Route = { type: string; body: string | Buffer; status?: number };
const publisherHosts = new Set(pilots.map(pilot => pilot.publisher.domain));
const feedRoute = (body: string | Buffer): Route => ({ type: "application/rss+xml", body });
const articleRoute = (body: string): Route => ({ type: "text/html", body });
const captureDirectory = process.env.DOBROVINKY_T501_CAPTURE_DIR;
const windowDirectory = process.env.DOBROVINKY_T501_WINDOW_DIR;
const runMobile = process.env.DOBROVINKY_T501_MOBILE === "1";

function offlineNetwork(routes: Map<string, Route>) {
  const requests: string[] = [];
  const unexpected: string[] = [];
  const dispatch: Dispatch = async ({ url, method, headers }) => {
    requests.push(url.href);
    expect(method).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
    const route = url.pathname === "/robots.txt" && publisherHosts.has(url.hostname)
      ? { type: "text/plain", body: "User-agent: *\nAllow: /\n" } : routes.get(url.href);
    if (!route) {
      unexpected.push(url.href);
      throw new Error("Missing offline publisher response");
    }
    return { status: route.status ?? 200, headers: { "content-type": route.type },
      body: Readable.from([Buffer.from(route.body)]) };
  };
  return { dispatch, resolve: async (host: string) => {
    if (!publisherHosts.has(host)) unexpected.push(host);
    expect(publisherHosts.has(host)).toBe(true);
    return ["93.184.216.34"];
  }, requests, unexpected };
}

async function replayDatabase(start = firstSlot) {
  const directory = mkdtempSync(join(tmpdir(), "dobrovinky-t501-"));
  const file = join(directory, "news.sqlite");
  const target = { kind: "local" as const, filename: file };
  const media = join(directory, "media"), journalPath = join(directory, "attempts.ndjson");
  mkdirSync(media, { mode: 0o700 });
  let now = start;
  const date = new Date(start);
  const period = date.toISOString().slice(0, 7);
  const startsAt = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const endsAt = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const writer = () => createWriter(target, { clock: clock.now, mediaDeliveryOrigin: deliveryOrigin });
  const sql = (query: string, ...args: string[]) => {
    const db = new DatabaseSync(file, { readOnly: true });
    try { return db.prepare(query).all(...args); } finally { db.close(); }
  };
  const cleanup = () => rmSync(directory, { recursive: true, force: true });
  try {
    const migrator = createMigrator(target, clock.now);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const setup = writer();
    try {
      await seedSources(setup);
      for (const pilot of pilots) {
        await setup.putPublisher({ ...pilot.publisher, enabled: true, revision: 2 });
        await setup.putSource({ ...pilot.source, enabled: true, revision: 2 });
      }
      const fence = await setup.claim({ job: "setup", owner: "fixture", dueAt: now, ttlMs: 180_000 });
      if (!fence) throw new Error("Missing setup fence");
      await setup.putCategory(fence, { id: "veda", slug: "veda", label: "Věda", active: true });
      await setup.observeQuota(fence, { period, startsAt, endsAt, measuredAt: now, validUntil: endsAt,
        allocatedBytes: 4_000_000, measuredPhysicalBytes: 0, historicalPeakBytes: 0, classALimit: 100,
        classBLimit: 100, usedAUpperBound: 0, usedBUpperBound: 0, recoveryA: 2, recoveryB: 2 });
      await setup.finishClaim(fence, "success", 0);
    } finally { setup.close(); }
    return { file, target, media, journalPath, clock, writer, sql, cleanup, period,
      setTime: (at: number) => { expect(at).toBeGreaterThanOrEqual(now); now = at; },
      nextSlot: () => { now = (Math.floor(now / slotMs) + 1) * slotMs; } };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function modelReplay() {
  let unavailableFor: string | undefined;
  const rejectedHeadlines = new Set([rejected.headline]);
  const calls: Array<{ schema: string; headline?: string }> = [];
  const unexpected: string[] = [];
  const transport: typeof fetch = async (url, request) => {
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(request?.method).toBe("POST");
    const payload = JSON.parse(String(request?.body));
    const schema = payload.text.format.name;
    const input = JSON.parse(payload.input[0].content[0].text);
    calls.push({ schema, headline: input.headline });
    if (schema === "editorial_summary_v2" && unavailableFor && input.headline === unavailableFor) {
      return new Response(null, { status: 503 });
    }
    let output: unknown;
    switch (schema) {
      case "editorial_summary_v2":
      case "editorial_full_v2": {
        const refuse = rejectedHeadlines.has(input.headline);
        output = { snapshot: input.snapshot, stress: refuse ? 4 : 0, core_subject_traumatic: refuse, flags: [],
          topic_tags: ["science"], interest: 4, credibility: 4, novelty: 4, category: "veda", image_ok: null,
          decision: refuse ? "reject" : "publish", confidence: 1, reason: refuse ? "Distressing subject" : "Community science" };
        break;
      }
      case "editorial_image":
        output = { binding: input.binding, safe: true, relevant: true, credited: true, depicts: "actual-subject",
          alt: "Testovací obrazový podklad", crops: Object.fromEntries(input.cropOrder.map((role: string) => [role, true])) };
        break;
      case "article_edition_v2": {
        if (input.original.headline === native.headline) {
          output = { snapshot: input.snapshot, scope: "full", headline: native.headline,
            perex: "Na procházkách dobrovolníci zanesli naleziště hub do mapy přístupné návštěvníkům lesa.",
            paragraphs: input.original.paragraphs, captions: input.original.captions };
        } else if (input.original.headline === foreign.headline) {
          output = { snapshot: input.snapshot, scope: "full", ...czechEdition };
        } else {
          unexpected.push(input.original.headline);
          throw new Error("No simulated edition for this item");
        }
        break;
      }
      case "article_editioncheck_v2":
        output = { snapshot: input.snapshot, decision: "pass", issues: [] };
        break;
      default:
        unexpected.push(schema);
        throw new Error("Missing offline model response");
    }
    return Response.json({ id: "fixture-result-" + calls.length, model: "fixture-model", status: "completed",
      usage: { input_tokens: 100, output_tokens: 100 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }] });
  };
  return { transport, calls, unexpected,
    reject: (headline: string) => rejectedHeadlines.add(headline),
    failSummaryFor: (headline: string) => { unavailableFor = headline; } };
}

it.skipIf(!captureDirectory)("T-501 verifies and ingests the five saved RSS response bodies", { timeout: 15_000 }, async () => {
  const db = await replayDatabase();
  const writer = db.writer();
  try {
    const routes = new Map<string, Route>();
    for (const [id, checkedAt, bytes, digest, entries] of recordings) {
      const pilot = pilots.find(candidate => candidate.source.id === id)!;
      const body = readFileSync(join(captureDirectory!, id + ".xml"));
      expect(body.length).toBe(bytes);
      expect(createHash("sha256").update(body).digest("hex")).toBe(digest);
      expect(Date.parse(checkedAt)).toBeLessThan(firstSlot);
      expect(parseFeed(body)).toHaveLength(entries);
      routes.set(pilot.source.url, feedRoute(body));
    }
    const network = offlineNetwork(routes);
    expect(await createIngestion({ writer, clock: db.clock, ...network }).tick()).toMatchObject({
      status: "ran", polled: 5, pollFailures: 0,
    });
    expect(db.sql(`SELECT source_id,
      sum(stage='prefiltered') AS queued, sum(stage='held') AS held
      FROM source_item GROUP BY source_id ORDER BY source_id`)).toEqual([
      { source_id: "mit-news", queued: 41, held: 7 },
      { source_id: "reasons-to-be-cheerful", queued: 7, held: 1 },
      { source_id: "sciencemag-cz", queued: 5, held: 5 },
      { source_id: "the-optimist-daily", queued: 7, held: 1 },
      { source_id: "upworthy", queued: 8, held: 2 },
    ]);
    expect(db.sql("SELECT id FROM public_article")).toEqual([]);
    expect(network.unexpected).toEqual([]);
  } finally { writer.close(); db.cleanup(); }
});

it.skipIf(!windowDirectory)("T-501 replays the approved 14-hour publisher window and bounded editorial cohort",
  { timeout: 60_000 }, async () => {
    const startsAt = Date.parse("2026-12-03T22:02:52.340Z");
    const captured = await loadRecordedWindow(windowDirectory!, { startsAt, slots: 56, sources: pilots });
    expect(captured.diagnostics).toEqual([]);
    expect(captured.archiveBytes).toBe(4_912_803);
    expect(captured.bodyCount).toBe(22);
    expect(captured.slots).toHaveLength(56);
    const statuses = { 200: 0, 304: 0 };
    for (const slot of captured.slots) {
      expect(slot.outcome).toBe("observed");
      expect(slot.feeds.size).toBe(5);
      for (const feed of slot.feeds.values()) statuses[feed.status]++;
    }
    expect(statuses).toEqual({ 200: 66, 304: 214 });
    expect(captured.cohort.map(row => [row.original?.paragraphs.length, row.hold, !!row.image])).toEqual([
      [9, "no-credited-lead", false], [25, undefined, true], [13, "no-credited-lead", false],
      [8, "no-credited-lead", false], [8, "no-credited-lead", false],
    ]);
    const db = await replayDatabase(startsAt);
    const writer = db.writer();
    try {
      let slot = 0;
      const intakeNetwork = captured.transport(() => slot);
      const ingestion = createIngestion({ writer, clock: db.clock, ...intakeNetwork });
      for (const observation of captured.slots) {
        db.setTime(observation.at);
        expect(await ingestion.tick()).toMatchObject({ status: "ran", polled: 5, pollFailures: 0, itemErrors: 0 });
        slot++;
      }
      expect(intakeNetwork.requests).toHaveLength(280);
      expect(intakeNetwork.denied).toEqual([]);
      expect(db.sql("SELECT * FROM public_article")).toEqual([]);

      const decisions = JSON.parse(readFileSync(join(windowDirectory!, "../20261203T220252Z-stand-ins.json"), "utf8")) as Array<{
        feedDigest: string; articleDigest: string; summaryDigest: string; fullTextDigest: string;
        review: { decision: "publish" | "reject"; stress: number; core_subject_traumatic: boolean;
          flags: string[]; topic_tags: string[]; interest: number; credibility: number; novelty: number; reason: string };
      }>;
      expect(decisions).toHaveLength(captured.cohort.length);
      const bound = new Map(captured.cohort.map(sample => {
        const [decision] = decisions.filter(row => row.feedDigest === sample.feedDigest &&
          row.articleDigest === sample.article?.receipt.bodySha256);
        expect(decision?.fullTextDigest).toBe(editionInputDigest(sample.original!));
        return [sample.url, decision];
      }));
      const offlineModelCalls = { summary: 0, full: 0 };
      const deniedModel: string[] = [];
      const transport: typeof fetch = async (url, request) => {
        expect(url).toBe("https://api.openai.com/v1/responses");
        expect(request?.method).toBe("POST");
        const payload = JSON.parse(String(request?.body));
        const schema = payload.text.format.name;
        const input = JSON.parse(payload.input[0].content[0].text);
        const decision = bound.get(input.sourceUrl);
        const summary = schema === "editorial_summary_v2" && decision?.summaryDigest === input.inputDigest;
        const full = schema === "editorial_full_v2" && !!decision &&
          editionInputDigest(input) === decision.fullTextDigest &&
          (await writer.getCurrentExtraction(input.subjectId, input.inputDigest))?.bodyDigest === decision.articleDigest;
        if (!decision || (!summary && !full)) {
          deniedModel.push(schema);
          throw new Error("Missing digest-bound offline editorial stand-in");
        }
        offlineModelCalls[summary ? "summary" : "full"]++;
        const review = summary ? { decision: "uncertain", stress: 0, core_subject_traumatic: false,
          flags: ["needs_context"], topic_tags: [], interest: 2, credibility: 2, novelty: 2,
          reason: "The listing needs the original article for a fit decision." } : decision.review;
        const output = { ...review, snapshot: input.snapshot, category: "veda", confidence: 1, image_ok: null };
        return Response.json({ id: "window-stand-in-" + (offlineModelCalls.summary + offlineModelCalls.full),
          model: "fixture-model", status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
          output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }] });
      };
      const network = captured.transport(slot, captured.cohort);
      // Drain the archived cohort in replay time after discovery. Other candidates remain in the queue.
      // Only the queue view changes. Stage transitions, extraction, reviews and holds use the real worker.
      const scoped = {
        ...writer,
        listDueSources: async () => [],
        listStageItems: async (...[stage, at, limit]: Parameters<typeof writer.listStageItems>) =>
          (await writer.listStageItems(stage, at, 500)).filter(item => bound.has(item.canonicalUrl)).slice(0, limit),
        listExtractionCandidates: async (...args: Parameters<typeof writer.listExtractionCandidates>) =>
          (await writer.listExtractionCandidates(...args)).filter(item => bound.has(item.canonicalUrl)),
      };
      const model = createEditorialModel({ writer: scoped, apiKey: "test-placeholder", projectId: "proj_fixture",
        journalPath: db.journalPath, now: db.clock.now, transport,
        primary: { model: "fixture-model", priceVersion: "fixture", expiresAt: startsAt + 2 * 86_400_000,
          contextTokens: 100_000, maxOutputTokens: 2000, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 } });
      const worker = createNewsWorker({ writer: scoped, model, clock: db.clock, network,
        storage: { bucket, deliveryOrigin, period: db.period, journalPath: db.journalPath,
          store: createLocalMediaStore(db.media, bucket).store } });
      for (let drain = 0; drain < 6; drain++) {
        db.setTime(startsAt + (slot + drain) * slotMs);
        await worker.tick();
      }
      expect(deniedModel).toEqual([]);
      expect(offlineModelCalls).toEqual({ summary: 5, full: 5 });
      expect(network.denied).toEqual([]);
      expect(network.requests).toHaveLength(5);
      for (const sample of captured.cohort) {
        const decision = bound.get(sample.url)!;
        expect(db.sql(`SELECT stage,reason FROM source_item WHERE canonical_url=?`, sample.url)).toEqual([
          decision.review.decision === "publish" ? { stage: "held", reason: "no-suitable-image" }
            : { stage: "rejected", reason: "full-reject" },
        ]);
      }
      expect(db.sql("SELECT id FROM public_article")).toEqual([]);

      const credited = captured.cohort[1];
      const image = credited.image!.receipt;
      const imageNetwork = captured.transport(-1, [credited]);
      const imageScope = imageFetchScope(mit, { paths: mit.source.hostPaths ?? [] }, image.requestUrl);
      const raster = await createSafeFetch({ clock: db.clock, ...imageNetwork })(image.requestUrl, "raster", imageScope);
      expect(raster.status).toBe(200);
      expect(raster.body.length).toBe(image.bytes);
      expect(sha256(raster.body)).toBe(image.bodySha256);
      expect(await fingerprintRaster(raster.body)).toMatchObject({ status: "ok", width: 900, height: 600 });
      expect(imageNetwork.requests).toEqual([image.requestUrl]);
      expect(imageNetwork.denied).toEqual([]);
    } finally { writer.close(); db.cleanup(); }
  });

function editionInputDigest(input: { headline: string; perex: string; paragraphs: string[]; captions: string[] }) {
  return sha256(JSON.stringify([input.headline, input.perex, input.paragraphs, input.captions]));
}

it("T-302 releases an uploaded publisher link only through the usual full editorial and media checks", async () => {
  const db = await replayDatabase();
  const writer = db.writer();
  try {
    await writer.putSource({ ...uploadedLinkSource, enabled: true, revision: 2 });
    const inbox = join(db.media, "upload-fixture");
    const incoming = join(inbox, "incoming");
    mkdirSync(incoming, { recursive: true });
    const payload = JSON.stringify([foreign.url]);
    writeFileSync(join(incoming, `publisher-links-${sha256(payload)}.json`), payload);
    const routes = new Map<string, Route>(pilots.map(pilot => [pilot.source.url,
      feedRoute('<rss version="2.0"><channel><title>Fixture</title></channel></rss>')]));
    routes.set(foreign.url, articleRoute(publisherPage(foreign)));
    routes.set(foreign.image, { type: "image/png", body: await sharp(Buffer.from(
      '<svg width="1000" height="700"><rect width="100%" height="100%" fill="#c46"/><circle fill="#052" cx="500" cy="350" r="220"/></svg>',
    )).png().toBuffer() });
    const network = offlineNetwork(routes);
    const fakeModel = modelReplay();
    const model = createEditorialModel({ writer, apiKey: "test-placeholder", projectId: "proj_fixture",
      journalPath: db.journalPath, now: db.clock.now, transport: fakeModel.transport,
      primary: { model: "fixture-model", priceVersion: "fixture", expiresAt: firstSlot + 46 * 3600_000,
        contextTokens: 100_000, maxOutputTokens: 2000, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 } });
    const ingestion = createIngestion({ writer, clock: db.clock, ...network, uploadedLinkInbox: inbox });
    const worker = createNewsWorker({ writer, model, clock: db.clock, network, ingestion,
      storage: { bucket, deliveryOrigin, period, journalPath: db.journalPath, store: createLocalMediaStore(db.media, bucket).store } });
    expect(await worker.tick()).toMatchObject({ acquired: { polled: 5, uploads: { imported: 1 } } });
    expect(db.sql("SELECT id FROM public_article")).toEqual([]);
    for (let slot = 1; slot < 48 && !db.sql("SELECT id FROM public_article").length; slot++) {
      db.nextSlot();
      await worker.tick();
    }
    expect(db.sql("SELECT headline FROM public_article")).toEqual([{ headline: czechEdition.headline }]);
    expect(db.sql(`SELECT s.source_id,s.discovery_url,summary.decision AS summary,summary.model AS summary_model,
      full_review.decision AS full_decision,image.decision AS image,summary.usage_id
      FROM article a JOIN source_item s ON s.id=a.item_id JOIN review summary ON summary.id=a.summary_review_id
      JOIN review full_review ON full_review.id=a.full_review_id JOIN review image ON image.id=a.image_review_id`)).toEqual([
      { source_id: uploadedLinkSource.id, discovery_url: null, summary: "hold", summary_model: "local-upload-intake",
        full_decision: "pass", image: "pass", usage_id: null },
    ]);
    expect(fakeModel.calls.map(call => call.schema)).toEqual([
      "editorial_full_v2", "editorial_image", "article_edition_v2", "article_editioncheck_v2",
    ]);
    expect(network.unexpected).toEqual([]);
  } finally { writer.close(); db.cleanup(); }
});

it("T-501 replays 96 slots and preserves reviewed releases across six injected faults", { timeout: 180_000 }, async () => {
  const db = await replayDatabase();
  try {
    const routes = new Map<string, Route>(baseStories.map(story => [story.pilot.source.url, feedRoute(reducedFeed(story))]));
    for (const story of [native, foreign, incomplete]) routes.set(story.url, articleRoute(publisherPage(story)));
    const imageRoute = async (background: string, marker: string): Promise<Route> => ({
      type: "image/png",
      body: await sharp(Buffer.from(
        `<svg width="1000" height="700"><rect width="100%" height="100%" fill="${background}"/>${marker}</svg>`,
      )).png().toBuffer(),
    });
    routes.set(native.image, await imageRoute("#ddd", '<path fill="#749" d="M0 0h400v700H0z"/>'));
    routes.set(foreign.image, await imageRoute("#c46", '<circle fill="#052" cx="500" cy="350" r="220"/>'));
    const network = offlineNetwork(routes);
    const fakeModel = modelReplay();
    const localStore = createLocalMediaStore(db.media, bucket).store;
    const failedWrites: string[] = [];
    let storageDown = false;
    const store = {
      ...localStore,
      async create(input: Parameters<typeof localStore.create>[0]) {
        if (storageDown) {
          failedWrites.push(input.key);
          throw new Error("Injected storage adapter outage");
        }
        return localStore.create(input);
      },
    };
    const tick = async () => {
      const writer = db.writer();
      try {
        const model = createEditorialModel({ writer, apiKey: "test-placeholder", projectId: "proj_fixture",
          journalPath: db.journalPath, now: db.clock.now, transport: fakeModel.transport,
          primary: { model: "fixture-model", priceVersion: "fixture", expiresAt: firstSlot + 46 * 3600_000,
            contextTokens: 100_000, maxOutputTokens: 2000, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 } });
        return await createNewsWorker({ writer, model, clock: db.clock, network,
          storage: { bucket, deliveryOrigin, period, journalPath: db.journalPath, store } }).tick();
      } finally { writer.close(); }
    };
    const publicRows = () => db.sql("SELECT * FROM public_article ORDER BY release_seq");
    const privateState = (url: string) => db.sql("SELECT stage,reason FROM source_item WHERE canonical_url=?", url);
    let afterSlot = () => {};
    const advance = async (slots: number) => {
      for (let i = 0; i < slots; i++) {
        db.nextSlot();
        expect(await tick()).toMatchObject({ status: "ran", acquired: { status: "ran" } });
        afterSlot();
      }
    };
    expect(await tick()).toMatchObject({ status: "ran", acquired: { status: "ran", polled: 5, pollFailures: 0 } });
    expect(publicRows()).toEqual([]);
    expect(fakeModel.calls).toEqual([]);
    const permittedHeadlines = new Set([native.headline, czechEdition.headline]);
    for (let slot = 1; slot < 48; slot++) {
      await advance(1);
      expect(publicRows().every(row => permittedHeadlines.has(String(row.headline)))).toBe(true);
    }
    const baseline = publicRows();
    expect(baseline.map(row => row.headline).sort()).toEqual([...permittedHeadlines].sort());
    expect(db.sql(`SELECT s.canonical_url, s.discovery_url, s.source_id, s.publisher_id, s.published_at, s.stage
      FROM source_item s ORDER BY s.source_id`)).toEqual(baseStories.map(story => ({
      canonical_url: story.url, discovery_url: story.pilot.source.url, source_id: story.pilot.source.id,
      publisher_id: story.pilot.publisher.id, published_at: Date.parse(story.published),
      stage: story === native || story === foreign ? "ready" : story === rejected ? "rejected" : "held",
    })).sort((a, b) => a.source_id.localeCompare(b.source_id)));
    expect(db.sql(`SELECT a.state, summary.decision AS summary, full_review.decision AS full_decision, image.decision AS image,
      json_extract(receipt.response_json, '$.decision') AS fidelity
      FROM article a JOIN review summary ON summary.id=a.summary_review_id
      JOIN review full_review ON full_review.id=a.full_review_id JOIN review image ON image.id=a.image_review_id
      JOIN czech_edition edition ON edition.article_id=a.id
      JOIN editorial_model_result receipt ON receipt.usage_id=edition.fidelity_usage_id
      ORDER BY a.release_seq`)).toEqual(Array.from({ length: 2 }, () => ({
      state: "published", summary: "pass", full_decision: "pass", image: "pass", fidelity: "pass",
    })));
    expect(network.requests).not.toContain(rejected.url);
    expect(network.requests).not.toContain(categoryHold.url);
    expect(network.requests).toContain(incomplete.url);

    const preserve = () => {
      expect(publicRows()).toEqual(baseline);
      expect(db.sql("SELECT state FROM article ORDER BY release_seq")).toEqual([{ state: "published" }, { state: "published" }]);
    };
    afterSlot = preserve;
    const sourceFailure = (reason: string) => {
      expect(db.sql("SELECT last_error FROM poll_state WHERE source_id=?", mit.source.id)).toEqual([{ last_error: reason }]);
      preserve();
    };

    // The failed source already supplied one of the releases.
    const mitFeed = routes.get(mit.source.url)!;
    const callsBeforePollFaults = fakeModel.calls.length;
    routes.set(mit.source.url, { ...mitFeed, status: 503 });
    db.nextSlot();
    expect(await tick()).toMatchObject({ acquired: { pollFailures: 1 } });
    sourceFailure("http-503");
    expect(privateState(foreign.url)).toMatchObject([{ stage: "ready" }]);

    // A complete item precedes the malformed suffix. No partial XML batch may enter the database.
    const malformedUrl = foreign.url.replace("library-telescope", "partial-corrupt-item");
    const malformed = reducedFeed(foreign).replaceAll(foreign.url, malformedUrl).replace("</channel>", "<broken>");
    routes.set(mit.source.url, feedRoute(malformed));
    await advance(2);
    sourceFailure("feed-malformed");
    expect(privateState(malformedUrl)).toEqual([]);
    routes.set(mit.source.url, mitFeed);
    await advance(4);
    expect(db.sql("SELECT last_error FROM poll_state WHERE source_id=?", mit.source.id)).toEqual([{ last_error: null }]);
    expect(fakeModel.calls).toHaveLength(callsBeforePollFaults);

    const modelFault = newMitStory("model-fault", "Observatory catalogues faint stars", "Volunteers catalogued stars in the northern sky.", db.clock.now());
    fakeModel.failSummaryFor(modelFault.headline);
    routes.set(mit.source.url, feedRoute(reducedFeed(modelFault)));
    await advance(4);
    expect(fakeModel.calls.filter(call => call.headline === modelFault.headline)).toEqual([
      { schema: "editorial_summary_v2", headline: modelFault.headline },
    ]);
    expect(privateState(modelFault.url)).toEqual([{ stage: "held", reason: "editorial-screening-failed" }]);
    expect(db.sql("SELECT purpose,status FROM llm_usage WHERE status='unknown'")).toEqual([{ purpose: "summary", status: "unknown" }]);
    expect(network.requests).not.toContain(modelFault.url);
    preserve();

    const extractorFault = newMitStory("extractor-fault", "Students map tidal flows", "The class measured water speed from the quay.", db.clock.now());
    routes.set(mit.source.url, feedRoute(reducedFeed(extractorFault)));
    routes.set(extractorFault.url, articleRoute(publisherPage(extractorFault, true)));
    await advance(4);
    expect(network.requests).toContain(extractorFault.url);
    expect(privateState(extractorFault.url)).toEqual([{ stage: "held", reason: "article-template" }]);
    expect(fakeModel.calls.filter(call => call.headline === extractorFault.headline)).toEqual([
      { schema: "editorial_summary_v2", headline: extractorFault.headline },
    ]);
    preserve();

    const storageFault = newMitStory("storage-fault", "Gardeners survey balcony bees", "Participants compared plants across balconies.", db.clock.now());
    routes.set(mit.source.url, feedRoute(reducedFeed(storageFault)));
    routes.set(storageFault.url, articleRoute(publisherPage(storageFault)));
    routes.set(storageFault.image, await imageRoute("#97c", '<path fill="#013" d="M0 0h1000v100H0z"/>'));
    storageDown = true;
    await advance(6);
    storageDown = false;
    expect(failedWrites, JSON.stringify(privateState(storageFault.url))).toHaveLength(1);
    expect(privateState(storageFault.url)).toEqual([{ stage: "held", reason: "image-storage-or-commit-held" }]);
    expect(db.sql("SELECT key,status FROM object_operation WHERE status='unknown'")).toEqual([
      { key: failedWrites[0], status: "unknown" },
    ]);
    preserve();

    const dbFault = newMitStory("database-fault", "Choir opens its rehearsal room", "Visitors can join a rehearsal at the library.", db.clock.now());
    fakeModel.reject(dbFault.headline);
    routes.set(mit.source.url, feedRoute(reducedFeed(dbFault)));
    await advance(1);
    expect(privateState(dbFault.url)).toEqual([{ stage: "prefiltered", reason: null }]);
    db.nextSlot();
    renameSync(db.file, db.file + ".offline");
    const requestsBeforeOutage = network.requests.length;
    const callsBeforeOutage = fakeModel.calls.length;
    try {
      await expect(tick()).rejects.toMatchObject({ code: "ENOENT" });
      expect(network.requests).toHaveLength(requestsBeforeOutage);
      expect(fakeModel.calls).toHaveLength(callsBeforeOutage);
    } finally { renameSync(db.file + ".offline", db.file); }
    expect(privateState(dbFault.url)).toEqual([{ stage: "prefiltered", reason: null }]);
    preserve();
    routes.set(mit.source.url, mitFeed);
    await advance(1);
    expect(privateState(dbFault.url)).toMatchObject([{ stage: "rejected" }]);
    expect(network.requests).not.toContain(dbFault.url);
    const closingSlot = firstSlot + 95 * slotMs;
    expect(db.clock.now()).toBeLessThan(closingSlot);
    while (db.clock.now() < closingSlot) await advance(1);
    preserve();

    const reader = createReader(db.target, { cursorKey: Buffer.alloc(32, 1) });
    let englishArticle: Article, czechArticle: Article;
    try {
      const { cards } = await reader.scanCards({ limit: 10 });
      expect(cards.map(card => card.headline).sort()).toEqual([...permittedHeadlines].sort());
      const english = await reader.getArticle(cards.find(card => card.headline === czechEdition.headline)!.slug);
      const czech = await reader.getArticle(cards.find(card => card.headline === native.headline)!.slug);
      if (!english || !czech) throw new Error("Missing reviewed release");
      englishArticle = english;
      czechArticle = czech;
      expect(english).toMatchObject({
        publisher: { name: mit.publisher.name, url: foreign.url, publishedAt: Date.parse(foreign.published) },
        original: { language: "en", headline: foreign.headline, perex: foreign.perex, paragraphs: englishParagraphs },
        czech: { language: "cs", ...czechEdition }, editionScope: "full",
      });
      expect(czech).toMatchObject({ publisher: { url: native.url }, original: null, editionScope: "full" });
    } finally { reader.close(); }
    expect(network.unexpected).toEqual([]);
    expect(fakeModel.unexpected).toEqual([]);
    if (runMobile) await verifyMobile(db, englishArticle, czechArticle);
  } finally { db.cleanup(); }
});
