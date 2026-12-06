import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { chromium, expect as browserExpect } from "@playwright/test";
import sharp from "sharp";
import { expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";
import { createWriter } from "../../lib/db/writer";
import { createImageIndex } from "../../lib/images/candidates";
import { imageDigest } from "../../lib/images/storage";
import type { Dispatch } from "../../lib/ingestion/fetch";
import { pilots } from "../../lib/ingestion/sources";
import { createIngestion, seedSources } from "../../worker/ingestion/cycle";
import { createNewsWorker } from "../../worker/editorial/cycle";
import { createEditorialModel } from "../../worker/editorial/model";
import { copyForMobileTest, nextProcess, processExit, startMobileTestServer } from "../../scripts/test/mobile-server";

it.each([
  { name: "publishes a story with its publisher lead" },
  { name: "reuses the publisher lead after a translation budget pause", pauseTranslation: true },
  { name: "replays a saved repair after a final factual review budget pause", pauseRepairReview: true },
  { name: "holds a story with an undersized publisher lead and no index", undersizedLead: true },
  { name: "publishes with a credited indexed fallback after the publisher lead fails", undersizedLead: true, useIndex: true },
  { name: "prefers a suitable publisher lead over indexed media", useIndex: true },
])("news worker $name", { timeout: 180_000 }, async ({ pauseTranslation = false, pauseRepairReview = false, undersizedLead, useIndex }) => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-news-e2e-"));
  const initial = Date.parse("2026-11-29T09:00:00Z");
  const publisherDate = "2026-11-17T15:00:00.000Z";
  let now = initial;
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const target = { kind: "local" as const, filename: join(dir, "news.sqlite") };
  const migrator = createMigrator(target, clock.now);
  await migrator.migrate(); migrator.close();
  const writer = createWriter(target, { clock: clock.now, mediaDeliveryOrigin: "https://delivery.example.org" });
  const reader = createReader(target, { clock: clock.now, cursorKey: Buffer.alloc(32, 1) });
  const schemas: string[] = [];
  let budgetPaused = false;
  const reserveEditorialUsage = writer.reserveEditorialUsage;
  writer.reserveEditorialUsage = async (...args) => {
    if (!budgetPaused && (pauseTranslation && args[1].purpose === "translation" ||
        pauseRepairReview && args[1].purpose === "fidelity" && schemas.includes("article_editionrepair_v1"))) {
      budgetPaused = true;
      throw new Error("Current cost budget cannot authorize this attempt");
    }
    return reserveEditorialUsage(...args);
  };
  try {
    await seedSources(writer);
    const mit = pilots.find(p => p.publisher.id === "mit-news")!;
    await writer.putPublisher({ ...mit.publisher, revision: 2, enabled: true });
    const listing = "https://oauth.reddit.com/r/UpliftingNews/new?limit=100&raw_json=1";
    await writer.putSource({ id: "reddit-r-upliftingnews-oauth", adapterKey: "reddit-oauth", adapterVersion: "reddit-oauth/1", kind: "link", url: listing, language: "en", attribution: "r/UpliftingNews", revision: 2, enabled: true, categories: ["UpliftingNews"], hostPaths: ["https://oauth.reddit.com/r/UpliftingNews/new", "https://news.mit.edu/"] });
    const commons = "https://media.example.org";
    const fallback = { origin: "commons" as const, sourceId: "fixture-commons", assetUrl: commons + "/assets/telescope.png",
      sourcePageUrl: commons + "/records/telescope", creator: "Fixture Archivist", credit: "Fixture Observatory Archive",
      license: "CC0 1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", tags: ["telescope"] };
    if (undersizedLead || useIndex) {
      await writer.putSource({ id: fallback.sourceId, kind: "image", adapterKey: "commons", adapterVersion: "fixture",
        url: commons, language: "en", attribution: "Fixture Commons", enabled: true, hostPaths: [commons + "/assets/"], revision: 1 });
    }
    const fence = (await writer.claim({ job: "setup", owner: "fixture", dueAt: now, ttlMs: 180_000 }))!;
    await writer.putCategory(fence, { id: "veda", slug: "veda", label: "Věda", active: true });
    await writer.observeQuota(fence, { period: "fixture-month", startsAt: initial, endsAt: initial + 31 * 86400_000, measuredAt: initial, validUntil: initial + 7200_000, allocatedBytes: 2_000_000, measuredPhysicalBytes: 0, historicalPeakBytes: 0, classALimit: 100, classBLimit: 100, usedAUpperBound: 0, usedBUpperBound: 0, recoveryA: 2, recoveryB: 2 });
    await writer.finishClaim(fence, "success", 0);
    const url = pauseTranslation ? "https://news.mit.edu/2026/library-garden-telescope-1101" : "https://publisher.example.org/stories/library-telescope";
    const imageUrl = pauseTranslation ? "https://news.mit.edu/sites/default/files/telescope.png" : "https://publisher.example.org/images/telescope.png";
    const paragraphs = ["Several observers assembled their own instrument and left detailed notes for everyone who used the community garden. Careful measurements from a nearby observatory confirmed their records the following week.", "The library printed the instructions and marked the calendar with moonless evenings. Future visitors will be able to follow the same directions and verify the original set of observations for themselves."];
    paragraphs[1] += " Club members retained their original handwritten logs for the reader to consult.".repeat(51);
    const translated = ["Několik pozorovatelů sestavilo vlastní přístroj a zanechalo podrobné poznámky pro všechny návštěvníky komunitní zahrady. Pečlivá měření z nedaleké observatoře jejich záznamy potvrdila následující týden.", "Knihovna vytiskla pokyny a vyznačila v kalendáři večery bez měsíce. Budoucí návštěvníci budou moci postupovat podle stejných pokynů a sami ověřit původní pozorování."];
    const condensed = [translated.join(" ")];
    const body = pauseTranslation
      ? `<main><h1>Library builds a community telescope</h1><div class="news-article--dek">Library volunteers record how they assembled a new observing tool.</div><div class="paragraph--type--content-block-text"><p>${paragraphs[0]}</p><figure><img src="${imageUrl}"><figcaption>Photo: Fixture Photographer</figcaption></figure><p>${paragraphs[1]}</p></div></main>`
      : `<article><h1>Library builds a community telescope</h1><div itemprop="articleBody"><p>${paragraphs[0]}</p><figure><img src="${imageUrl}"><figcaption>Photo: Fixture Photographer</figcaption></figure><p>${paragraphs[1]}</p></div></article>`;
    const html = `<html lang="en"><head><link rel="canonical" href="${url}"><meta property="article:published_time" content="${publisherDate}"><meta name="author" content="Fixture Author"></head><body>${body}</body></html>`;
    const png = await sharp({ create: { width: 1000, height: 700, channels: 3, background: "#2a8245" } }).png().toBuffer();
    const leadPng = undersizedLead
      ? await sharp({ create: { width: 899, height: 450, channels: 3, background: "#123456" } }).png().toBuffer() : png;
    const requests: string[] = [];
    const dispatch: Dispatch = async ({ url: request }) => {
      requests.push(request.href);
      let body: Buffer; let type = "application/json";
      if (request.href === "https://www.reddit.com/api/v1/access_token") body = Buffer.from(JSON.stringify({ token_type: "bearer", access_token: "fixture-bearer", expires_in: 3600 }));
      else if (request.href === listing) body = Buffer.from(JSON.stringify({ kind: "Listing", data: { children: [{ kind: "t3", data: { name: "t3_fixture1", id: "fixture1", title: "A telescope for a library garden", subreddit: "UpliftingNews", permalink: "/r/UpliftingNews/comments/fixture1/library_telescope/", created_utc: initial / 1000 - 100, score: 42, url, is_self: false, is_video: false, over_18: false, stickied: false } }, { kind: "t3", data: { name: "t3_rejected", id: "rejected", title: "A community celebration", subreddit: "UpliftingNews", permalink: "/r/UpliftingNews/comments/rejected/incident/", created_utc: initial / 1000 - 200, score: 12, url: "https://news.mit.edu/2026/community-celebration-1102", is_self: false, is_video: false, over_18: false, stickied: false } }] } }));
      else if (request.pathname === "/robots.txt") { type = "text/plain"; body = Buffer.from("User-agent: *\nAllow: /\n"); }
      else if (request.href === url) { type = "text/html"; body = Buffer.from(html); }
      else if (request.href === imageUrl) {
        if (pauseTranslation && requests.filter(value => value === imageUrl).length > 1) {
          return { status: 503, headers: { "content-type": "text/plain" }, body: (async function* () { yield Buffer.from("unavailable"); })() };
        }
        type = "image/png"; body = leadPng;
      }
      else if (request.href === fallback.assetUrl) { type = "image/png"; body = png; }
      else throw new Error("Unexpected offline request: " + request.href);
      return { status: 200, headers: { "content-type": type }, body: (async function* () { yield body; })() };
    };
    const network = { dispatch, resolve: async () => ["93.184.216.34"] };
    const fullLanguages: string[] = [];
    const model = createEditorialModel({ writer, apiKey: "fixture-key", projectId: "proj_fixture", journalPath: join(dir, "attempts.ndjson"), now: clock.now,
      primary: { model: "recorded", priceVersion: "fixture", expiresAt: initial + 86400_000, contextTokens: 100_000, maxOutputTokens: 2_000, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 },
      transport: async (_url, init) => {
        const payload = JSON.parse(String(init?.body));
        const schema = payload.text.format.name; schemas.push(schema);
        const input = JSON.parse(payload.input[0].content[0].text);
        if (schema === "editorial_full_v2") fullLanguages.push(input.language);
        let output: unknown;
        if (schema.startsWith("editorial_summary") || schema.startsWith("editorial_full")) output = input.headline === "A community celebration"
          ? { snapshot: input.snapshot, stress: 4, core_subject_traumatic: true, flags: [], topic_tags: ["incident"], interest: 4, credibility: 4, novelty: 4, category: "veda", image_ok: null, decision: "reject", confidence: 1, reason: "Traumatic central subject" }
          : { snapshot: input.snapshot, stress: 0, core_subject_traumatic: false, flags: schema === "editorial_summary_v2" ? ["needs_context"] : [], topic_tags: ["astronomy"], interest: 4, credibility: 4, novelty: 4, category: "veda", image_ok: null, decision: schema === "editorial_summary_v2" ? "uncertain" : "publish", confidence: 1, reason: "Community science" };
        else if (schema === "editorial_image") output = { binding: input.binding, safe: true, relevant: true, credited: true,
          depicts: input.provenance.origin === "commons" ? "contextual-illustration" : "actual-subject",
          alt: "Komunitní dalekohled", crops: Object.fromEntries(input.cropOrder.map((role: string) => [role, true])) };
        else if (schema === "article_edition_v2" || schema === "article_editionrevise_v2") {
          expect(payload.text.format.schema.properties.scope.enum).toEqual(["full", "shortened"]);
          const text = { headline: pauseRepairReview ? "Knihovníci sestavili komunitní dalekohled" : "Knihovna sestavila komunitní dalekohled",
            perex: "Dobrovolníci knihovny zaznamenali, jak sestavili nový pozorovací přístroj.", c0: "Foto: Fixture Photographer" };
          output = { snapshot: input.snapshot, headline: text.headline, perex: text.perex, paragraphs: condensed, captions: [text.c0], scope: "shortened" };
        } else if (schema === "article_editionrepair_v1") {
          expect(input.feedback.issues).toEqual(["Attribute construction to the observers."]);
          output = { snapshot: input.snapshot, edits: [{ section: "headline", index: 0, text: "Pozorovatelé sestavili komunitní dalekohled" }] };
        } else if (schema === "article_editioncheck_v2") {
          const hold = pauseRepairReview && !schemas.includes("article_editionrepair_v1");
          if (pauseRepairReview && !hold) expect(input.edition.headline).toBe("Pozorovatelé sestavili komunitní dalekohled");
          output = { snapshot: input.snapshot, decision: hold ? "hold" : "pass", issues: hold ? ["Attribute construction to the observers."] : [] };
        } else throw new Error("Unexpected schema: " + schema);
        return new Response(JSON.stringify({ id: "receipt-" + schemas.length, model: "recorded", status: "completed", usage: { input_tokens: 100, output_tokens: 100 }, output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }] }), { status: 200 });
      } });
    const memory = new Map<string, Buffer>();
    const storage = { bucket: "fixture", deliveryOrigin: "https://delivery.example.org", period: "fixture-month", journalPath: join(dir, "attempts.ndjson"), store: {
      create: async ({ key, data }: { key: string; data: Buffer }) => { memory.set(key, Buffer.from(data)); return { kind: "created" as const, digest: imageDigest(data), bytes: data.length }; },
      read: async ({ key }: { key: string }) => memory.get(key) ?? null,
    } };
    const ingestion = createIngestion({ writer, clock, ...network, redditOAuth: { clientId: "fixture-id", clientSecret: "fixture-proof", username: "fixture-user" } });
    const worker = createNewsWorker({ writer, model, storage, clock, network, ingestion,
      ...(useIndex ? { imageIndex: createImageIndex([fallback]) } : {}) });
    let observedPause = false;
    for (let slot = 0; slot < 6; slot++) {
      const result = await worker.tick();
      if (result.status === "ran" && result.paused) {
        expect(pauseTranslation || pauseRepairReview).toBe(true);
        expect(budgetPaused).toBe(true);
        expect(requests.filter(value => value === imageUrl)).toHaveLength(1);
        expect(schemas).toContain("editorial_image");
        if (pauseTranslation) expect(schemas).not.toContain("article_edition_v2");
        if (pauseRepairReview) expect(schemas.at(-1)).toBe("article_editionrepair_v1");
        expect((await reader.scanCards({ limit: 10 })).cards).toHaveLength(0);
        const pausedDb = new DatabaseSync(target.filename, { readOnly: true });
        try {
          expect(pausedDb.prepare("SELECT count(*) AS n FROM editorial_image_selection").get()?.n).toBe(1);
          expect(pausedDb.prepare("SELECT count(*) AS n FROM llm_usage WHERE purpose='translation'").get()?.n).toBe(pauseRepairReview ? 3 : 0);
          expect(pausedDb.prepare("SELECT stage FROM source_item WHERE external_id='t3_fixture1'").get()?.stage).toBe("full-passed");
        } finally { pausedDb.close(); }
        observedPause = true;
      }
      now += 900_000;
    }
    expect(observedPause).toBe(pauseTranslation || pauseRepairReview);
    const cards = await reader.scanCards({ limit: 10 });
    const usedFallback = undersizedLead && useIndex;
    expect(requests.filter(value => value === imageUrl || value === fallback.assetUrl))
      .toEqual(usedFallback ? [imageUrl, fallback.assetUrl] : [imageUrl]);
    if (undersizedLead && !useIndex) {
      expect(cards.cards).toHaveLength(0);
      expect(schemas).not.toContain("editorial_image");
      const db = new DatabaseSync(target.filename, { readOnly: true });
      try {
        expect(db.prepare("SELECT stage,reason FROM source_item WHERE external_id='t3_fixture1'").get())
          .toEqual({ stage: "held", reason: "no-suitable-image" });
      } finally { db.close(); }
      return;
    }
    expect(cards.cards).toHaveLength(1);
    const article = await reader.getArticle(cards.cards[0].slug);
    expect(article).toMatchObject({ original: { paragraphs }, czech: { paragraphs: condensed }, editionScope: "shortened",
      image: usedFallback
        ? { normalizedUrl: fallback.assetUrl, sourcePageUrl: fallback.sourcePageUrl, creator: fallback.creator,
          credit: fallback.credit, license: fallback.license, licenseUrl: fallback.licenseUrl,
          illustration: true, illustrationCaption: "Ilustrační foto" }
        : { normalizedUrl: imageUrl, credit: "Fixture Photographer", illustration: false } });
    expect(article?.image.renditions.map(rendition => rendition.role).sort())
      .toEqual(["article-lead", "card-wide", "portrait", "small-wide", "thumb"]);
    expect(article?.publisher.publishedAt).toBe(Date.parse(publisherDate));
    expect(article?.releasedAt).toBeGreaterThanOrEqual(initial);
    expect(fullLanguages).toEqual(["en"]);
    expect(JSON.stringify(article)).toContain(url);
    expect(requests).not.toContain("https://news.mit.edu/2026/community-celebration-1102");
    expect(JSON.stringify(cards.cards)).not.toContain("community celebration");
    expect(schemas).toEqual(expect.arrayContaining(["editorial_summary_v2", "editorial_full_v2", "editorial_image", "article_edition_v2", "article_editioncheck_v2"]));
    if (pauseRepairReview) {
      expect(schemas.filter(name => name.startsWith("article_edition"))).toEqual([
        "article_edition_v2", "article_editioncheck_v2", "article_editionrevise_v2", "article_editioncheck_v2",
        "article_editionrepair_v1", "article_editioncheck_v2",
      ]);
      expect(article?.czech?.headline).toBe("Pozorovatelé sestavili komunitní dalekohled");
    }
    expect(await worker.tick()).toMatchObject({ status: "ran" });
    expect(await worker.tick()).toMatchObject({ status: "coalesced" });
    expect((await reader.scanCards({ limit: 10 })).cards).toHaveLength(1);
    if ((usedFallback || (!pauseTranslation && !pauseRepairReview && !undersizedLead && !useIndex)) && process.env.DOBROVINKY_NEWS_HTTP_TEST === "1") {
      const workspace = await copyForMobileTest();
      try {
        expect(await processExit(nextProcess(workspace.app, ["build", "--webpack"]))).toBe(0);
        const listener = createServer();
        await new Promise<void>((resolve, reject) => { listener.once("error", reject); listener.listen(0, "127.0.0.1", resolve); });
        const address = listener.address();
        if (!address || typeof address === "string") throw new Error("No loopback port");
        const port = address.port;
        await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
        const server = await startMobileTestServer(workspace.app, port, { DOBROVINKY_LOCAL_DB: target.filename,
          DOBROVINKY_LOCAL_FIXTURE_TIME: String(now), DOBROVINKY_CURSOR_SECRET: randomBytes(32).toString("base64url") });
        try {
          const home = await fetch(server.url + "/");
          expect(home.status).toBe(200);
          const homeHtml = await home.text();
          expect(homeHtml).toContain("Knihovna sestavila komunitní dalekohled");
          expect(homeHtml).not.toContain("A community celebration");
          const articleUrl = server.url + "/clanek/" + cards.cards[0].slug;
          const detail = await fetch(articleUrl);
          expect(detail.status).toBe(200);
          const detailHtml = await detail.text();
          for (const text of [...paragraphs, ...condensed, "Zkrácená česká verze článku.", url, publisherDate]) expect(detailHtml).toContain(text);
          if (usedFallback) {
            const browser = await chromium.launch();
            try {
              const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
              await page.route("**/*", route => new URL(route.request().url()).origin === server.url ? route.continue() : route.abort());
              expect((await page.goto(articleUrl))?.status()).toBe(200);
              const figure = page.locator("article figure");
              const credit = figure.locator("figcaption");
              const sourceCaptions = page.locator("article [data-caption]");
              const checkCaptions = async (text: string, language: string) => {
                await browserExpect(credit).not.toContainText("Fixture Photographer");
                await browserExpect(credit.getByRole("link", { name: "Fixture Observatory Archive" })).toHaveAttribute("href", fallback.sourcePageUrl);
                await browserExpect(credit.getByRole("link", { name: "CC0 1.0" })).toHaveAttribute("href", fallback.licenseUrl);
                await browserExpect(figure.getByRole("img")).toHaveAccessibleDescription("Ilustrační foto");
                await browserExpect(figure.locator("[data-caption]")).toHaveCount(0);
                await browserExpect(page.getByText("Popisky fotografií ze zdrojového článku:", { exact: true })).toBeVisible();
                await browserExpect(sourceCaptions).toHaveText(text);
                await browserExpect(sourceCaptions).toHaveAttribute("lang", language);
                await browserExpect(page).toHaveURL(articleUrl);
                expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
              };
              await checkCaptions("Foto: Fixture Photographer", "cs");
              await page.getByRole("button", { name: "Originál (angličtina)" }).click();
              await checkCaptions("Photo: Fixture Photographer", "en");
              await page.getByRole("button", { name: "Čeština" }).click();
              await checkCaptions("Foto: Fixture Photographer", "cs");
            } finally { await browser.close(); }
          }
        } finally { await server.stop(); }
      } finally { await workspace.cleanup(); }
    }
    const db = new DatabaseSync(target.filename, { readOnly: true });
    try {
      expect(db.prepare("SELECT count(*) AS n FROM llm_usage WHERE status='confirmed'").get()?.n).toBe(pauseRepairReview ? 10 : 6);
      expect(db.prepare("SELECT stage FROM source_item WHERE external_id='t3_rejected'").get()?.stage).toBe("rejected");
      expect(db.prepare(`SELECT decision,raw_decision,flags FROM review WHERE stage='summary' AND decision='hold'`).get())
        .toEqual({ decision: "hold", raw_decision: "hold", flags: '["needs_context"]' });
      expect(db.prepare(`SELECT e.scope,v.paragraphs,u.status FROM czech_edition e
        JOIN article_version v ON v.id=e.original_version_id JOIN llm_usage u ON u.request_id=e.fidelity_usage_id`).get())
        .toEqual({ scope: "shortened", paragraphs: JSON.stringify(paragraphs), status: "confirmed" });
    } finally { db.close(); }
    const restoreFence = (await writer.claim({ job: "restore", owner: "fixture", dueAt: now, ttlMs: 180_000 }))!;
    if (pauseTranslation) {
      const writable = new DatabaseSync(target.filename);
      try {
        writable.exec(`UPDATE editorial_model_result SET response_json=json_set(response_json,
          '$.decision','hold','$.issues',json_array('A material fact differed.'))
          WHERE usage_id=(SELECT fidelity_usage_id FROM czech_edition)`);
      } finally { writable.close(); }
      await expect(writer.beginRestoredIncarnation(restoreFence)).rejects.toThrow("fidelity assessment did not pass");
    } else {
      await writer.beginRestoredIncarnation(restoreFence);
    }
    expect(await reader.getArticle(cards.cards[0].slug)).toEqual(article);
  } finally { reader.close(); writer.close(); rmSync(dir, { recursive: true, force: true }); }
});
