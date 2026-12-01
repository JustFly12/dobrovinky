import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";
import { createWriter } from "../../lib/db/writer";
import { pilots } from "../../lib/ingestion/sources";
import { copyForMobileTest, nextProcess, processExit, startMobileTestServer } from "../../scripts/test/mobile-server";

const network = vi.hoisted(() => ({ request: vi.fn(), resolve4: vi.fn(), resolve6: vi.fn() }));
vi.mock("node:https", () => network);
vi.mock("node:dns/promises", () => network);
vi.mock("node:timers/promises", async importOriginal => {
  const timers = await importOriginal<typeof import("node:timers/promises")>();
  return { ...timers, setTimeout: async (ms: number) => {
    if (vi.isFakeTimers()) vi.setSystemTime(Date.now() + ms);
    else await timers.setTimeout(ms);
  } };
});

const initial = Date.parse("2026-11-29T09:00:00Z");
const period = "2026-11";
const published = "2026-11-28T15:00:00Z";
const deliveryOrigin = "https://delivery.example.org";
const bucket = "fixture";
const [science, mit] = pilots;
const czech = {
  url: "https://sciencemag.cz/houbova-mapa-v-lese/",
  image: "https://sciencemag.cz/wp-content/uploads/forest.png",
  headline: "Dobrovolníci zmapovali houby v lese",
  perex: "Otevřená mapa přibližuje výskyt hub na okraji města.",
  byline: "Jana Lesná",
  credit: "Milan Hájek",
  paragraphs: [
    "Dobrovolníci procházeli lesní cesty a zaznamenávali místa, kde se po dešti objevily houby. Svá pozorování ukládali do společné mapy, kterou mohou bezplatně používat návštěvníci lesa.",
    "Místní knihovna uložila tištěnou mapu do studovny a uspořádala setkání s přírodovědci. Další pozorování budou vědci ověřovat společně s obyvateli města během podzimních procházek.",
  ],
};
const english = {
  url: "https://news.mit.edu/2026/library-garden-telescope-1101",
  image: "https://news.mit.edu/sites/default/files/telescope.png",
  headline: "Library builds a community telescope",
  perex: "Library volunteers recorded how they assembled a new observing tool.",
  byline: "Alex Garden",
  credit: "Morgan Lake",
  paragraphs: [
    "Several observers assembled their own instrument and left detailed notes for everyone who used the community garden. Careful measurements from a nearby observatory confirmed their records the following week.",
    "The library printed the instructions and marked the calendar with moonless evenings. Future visitors will be able to follow the same directions and verify the original set of observations for themselves.",
  ],
};
const translated = {
  headline: "Knihovna sestavila komunitní dalekohled",
  perex: "Dobrovolníci knihovny zaznamenali, jak sestavili nový pozorovací přístroj.",
  p0: "Několik pozorovatelů sestavilo vlastní přístroj a zanechalo podrobné poznámky pro všechny návštěvníky komunitní zahrady. Pečlivá měření z nedaleké observatoře jejich záznamy potvrdila následující týden.",
  p1: "Knihovna vytiskla pokyny a vyznačila v kalendáři večery bez měsíce. Budoucí návštěvníci budou moci postupovat podle stejných pokynů a sami ověřit původní pozorování.",
  c0: "Foto: Morgan Lake",
};
const rejected = { ...english, url: "https://news.mit.edu/2026/community-celebration-1102", headline: "A community celebration" };
const incomplete = { ...czech, url: "https://sciencemag.cz/obnova-lesni-stezky/", headline: "Obnova lesní stezky" };
const unrelated = { ...english, url: "https://wire.example.org/2026/agency-1103", headline: "Unrelated wire agency story" };
const rssItem = (story: typeof czech, category: string) => `<item><guid>${story.url}</guid>
  <link>${story.url}</link><title>${story.headline}</title><category>${category}</category>
  <description>${story.perex}</description><pubDate>Sat, 28 Nov 2026 15:00:00 GMT</pubDate>
  <media:thumbnail url="${story.image}"/></item>`;
const rss = (...items: string[]) => `<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>${items.join("")}</channel></rss>`;
const paragraphs = (story: typeof czech) => story.paragraphs.map(p => "<p>" + p + "</p>").join("");
const article = (story: typeof czech, language: string, body: string) => `<html lang="${language}"><head>
  <link rel="canonical" href="${story.url}"><meta property="article:published_time" content="${published}">
  <meta name="author" content="${story.byline}"></head><body>${body}</body></html>`;

async function fixturePort() {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = listener.address();
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("No loopback port");
  return address.port;
}

it("runs RSS-only news-tick across restarts and renders English and Czech publisher stories", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-direct-news-"));
  const file = join(dir, "news.sqlite");
  const target = { kind: "local" as const, filename: file };
  const realFetch = globalThis.fetch;
  try {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(initial);
    const { runNewsCli } = await import("../../worker/editorial/cli");
    const { seedSources } = await import("../../worker/ingestion/cycle");
    const migrator = createMigrator(target, Date.now);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const mediaDir = join(dir, "media"), ratesFile = join(dir, "model-rates.json");
    mkdirSync(mediaDir, { mode: 0o700 });
    writeFileSync(ratesFile, JSON.stringify({ primary: { model: "recorded", priceVersion: "fixture",
      expiresAt: initial + 86400_000, contextTokens: 100_000, maxOutputTokens: 2_000,
      inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 } }), { mode: 0o600 });
    const environment = {
      MEDIA_BUCKET: bucket, MEDIA_ORIGIN: deliveryOrigin, MEDIA_DIRECTORY: mediaDir, MODEL_RATES_FILE: ratesFile,
      OPENAI_API_KEY: "fixture-key", OPENAI_PROJECT_ID: "proj_fixture", JOURNAL_PATH: join(dir, "attempts.ndjson"),
      REDDIT_CLIENT_ID: undefined, REDDIT_CLIENT_SECRET: undefined, REDDIT_USERNAME: undefined,
      REFRESH_URL: undefined, REFRESH_SECRET: undefined, TASTE_PROFILE: undefined,
    };
    for (const [key, value] of Object.entries(environment)) vi.stubEnv("DOBROVINKY_" + key, value);

    const writer = createWriter(target, { mediaDeliveryOrigin: deliveryOrigin });
    try {
      await seedSources(writer);
      expect(await writer.listDueSources(initial)).toEqual([]);
      for (const pilot of [science, mit]) {
        await writer.putPublisher({ ...pilot.publisher, enabled: true, revision: 3, notes: "fixture operator note" });
        await writer.putSource({ ...pilot.source, enabled: true, revision: 4, minimumDelayMs: 4000,
          categories: [pilot.source.id === science.source.id ? "Věda" : "Research"] });
      }
      await seedSources(writer);
      expect((await writer.listDueSources(initial)).map(({ id, revision, minimumDelayMs, categories }) =>
        ({ id, revision, minimumDelayMs, categories }))).toEqual([
        { id: science.source.id, revision: 4, minimumDelayMs: 4000, categories: ["Věda"] },
        { id: mit.source.id, revision: 4, minimumDelayMs: 4000, categories: ["Research"] },
      ]);
      const fence = (await writer.claim({ job: "setup", owner: "fixture", dueAt: initial, ttlMs: 180_000 }))!;
      await writer.putCategory(fence, { id: "veda", slug: "veda", label: "Věda", active: true });
      await writer.observeQuota(fence, { period, startsAt: Date.parse("2026-11-01T00:00:00Z"),
        endsAt: Date.parse("2026-12-01T00:00:00Z"), measuredAt: initial, validUntil: initial + 4 * 3600_000,
        allocatedBytes: 2_000_000, measuredPhysicalBytes: 0, historicalPeakBytes: 0, classALimit: 100,
        classBLimit: 100, usedAUpperBound: 0, usedBUpperBound: 0, recoveryA: 2, recoveryB: 2 });
      await writer.finishClaim(fence, "success", 0);
    } finally { writer.close(); }

    const hosts = new Set([science.publisher.domain, mit.publisher.domain]);
    network.resolve4.mockImplementation(async (host: string) => {
      expect(hosts.has(host)).toBe(true);
      return ["93.184.216.34"];
    });
    network.resolve6.mockResolvedValue([]);
    const images = await Promise.all([["#222", "#afa"], ["#fda", "#402"]].map(([from, to]) => sharp(Buffer.from(
      `<svg width="1000" height="700"><defs><linearGradient id="shade"><stop stop-color="${from}"/>
        <stop offset="1" stop-color="${to}"/></linearGradient></defs>
        <rect width="1000" height="700" fill="url(#shade)"/></svg>`,
    )).png().toBuffer()));
    const routes = new Map<string, [string, string | Buffer]>([
      [science.source.url, ["application/rss+xml", rss(rssItem(czech, "Věda"), rssItem(incomplete, "Věda"))]],
      [mit.source.url, ["application/rss+xml", rss(rssItem(english, "Research"), rssItem(rejected, "Research"), rssItem(unrelated, "Research"))]],
      [czech.image, ["image/png", images[0]]],
      [english.image, ["image/png", images[1]]],
      [czech.url, ["text/html", article(czech, "cs", `<article id="the-post"><h1>${czech.headline}</h1>
        <div class="article-dek">${czech.perex}</div><div class="entry">${paragraphs(czech)}
        <figure><img src="${czech.image}"><figcaption>Foto: ${czech.credit}</figcaption></figure></div></article>`)]],
      [english.url, ["text/html", article(english, "en", `<main><h1>${english.headline}</h1>
        <div class="news-article--dek">${english.perex}</div><div class="paragraph--type--content-block-text">${paragraphs(english)}
        <figure><img src="${english.image}"><figcaption>Photo: ${english.credit}</figcaption></figure></div></main>`)]],
      [incomplete.url, ["text/html", article(incomplete, "cs", `<article id="the-post"><h1>${incomplete.headline}</h1>
        <div class="entry"><p>${incomplete.perex}</p><p>Subscribe to continue reading</p></div></article>`)]],
    ]);
    const requests: string[] = [];
    let corruptFeed = false;
    network.request.mockImplementation((url: URL, options: { headers: Record<string, string>; method: string },
      callback: (response: Readable) => void) => {
      requests.push(url.href);
      expect(options.method).toBe("GET");
      expect(options.headers.authorization).toBeUndefined();
      const route = url.pathname === "/robots.txt" && hosts.has(url.hostname)
        ? ["text/plain", "User-agent: *\nAllow: /\n"] as const : routes.get(url.href);
      if (!route) throw new Error("Unexpected offline publisher request");
      const [type, body] = route;
      const response = Readable.from([Buffer.from(corruptFeed && url.href === mit.source.url ? "<rss><channel>" : body)]);
      const request = new EventEmitter();
      return Object.assign(request, { end: () => callback(Object.assign(response, {
        statusCode: 200, headers: { "content-type": type },
      })) });
    });

    const calls: Array<{ schema: string; input: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.openai.com/v1/responses");
      const payload = JSON.parse(String(init?.body));
      const schema: string = payload.text.format.name;
      const input = JSON.parse(payload.input[0].content[0].text);
      calls.push({ schema, input });
      let output;
      if (schema === "editorial_summary_v2" || schema === "editorial_full_v2") {
        const reject = input.headline === rejected.headline;
        output = { snapshot: input.snapshot, stress: reject ? 4 : 0, core_subject_traumatic: reject, flags: [],
          topic_tags: ["science"], interest: 4, credibility: 4, novelty: 4, category: "veda", image_ok: null,
          decision: reject ? "reject" : "publish", confidence: 1, reason: reject ? "Traumatic central subject" : "Community science" };
      } else if (schema === "editorial_image") {
        output = { binding: input.binding, safe: true, relevant: true, credited: true, depicts: "actual-subject",
          alt: "Ilustrační popis snímku", crops: Object.fromEntries(input.cropOrder.map((role: string) => [role, true])) };
      } else if (schema === "article_edition_v2") {
        const native = input.original.language === "cs";
        output = { snapshot: input.snapshot, scope: "full", headline: native ? czech.headline : translated.headline,
          perex: native ? "Vědci popsali další výsledky společného výzkumu." : translated.perex,
          paragraphs: native ? czech.paragraphs : [translated.p0, translated.p1], captions: native ? input.original.captions : [translated.c0] };
      } else if (schema === "article_editioncheck_v2") {
        output = { snapshot: input.snapshot, decision: "pass", issues: [] };
      } else throw new Error("Unexpected model schema");
      return new Response(JSON.stringify({ id: "receipt-" + calls.length, model: "recorded", status: "completed",
        usage: { input_tokens: 100, output_tokens: 100 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }] }));
    });

    // Each CLI invocation opens and closes its own writer, model and local store.
    const tick = () => runNewsCli(["news-tick", "--file", file]);
    const advance = () => vi.setSystemTime((Math.floor(Date.now() / 900_000) + 1) * 900_000);
    const reader = createReader(target, { cursorKey: Buffer.alloc(32, 1) });
    let publicArticles;
    try {
      for (let slot = 0; slot < 10; slot++) {
        expect(await tick()).toMatchObject({ status: "ran", acquired: { status: "ran" } });
        if (slot === 0) {
          expect((await reader.scanCards({ limit: 10 })).cards).toEqual([]);
          const observed = requests.length;
          expect(await tick()).toMatchObject({ status: "coalesced", acquired: { status: "coalesced" } });
          expect(requests).toHaveLength(observed);
        }
        advance();
      }

      const { cards } = await reader.scanCards({ limit: 10 });
      expect(cards.map(card => card.headline).sort()).toEqual([czech.headline, translated.headline].sort());
      publicArticles = await Promise.all(cards.map(card => reader.getArticle(card.slug)));
      expect(publicArticles).toEqual(expect.arrayContaining([
        expect.objectContaining({ publisher: { name: science.publisher.name, url: czech.url,
          byline: czech.byline, publishedAt: Date.parse(published) },
        original: null, translationNotice: null, editionScope: "full", czech: expect.objectContaining({
          language: "cs", headline: czech.headline, perex: "Vědci popsali další výsledky společného výzkumu.", paragraphs: czech.paragraphs,
        }), image: expect.objectContaining({ normalizedUrl: czech.image, credit: czech.credit }) }),
        expect.objectContaining({ publisher: { name: mit.publisher.name, url: english.url,
          byline: english.byline, publishedAt: Date.parse(published) },
        original: expect.objectContaining({ language: "en", headline: english.headline, perex: english.perex, paragraphs: english.paragraphs }),
        czech: expect.objectContaining({ language: "cs", headline: translated.headline, perex: translated.perex,
          paragraphs: [translated.p0, translated.p1] }),
        image: expect.objectContaining({ normalizedUrl: english.image, credit: english.credit }) }),
      ]));
      const confirmed = calls.length;
      corruptFeed = true;
      expect(await tick()).toMatchObject({ status: "ran", acquired: { status: "ran", pollFailures: 1 } });
      expect((await reader.scanCards({ limit: 10 })).cards).toEqual(cards);
      expect(calls).toHaveLength(confirmed);
    } finally { reader.close(); }

    const db = new DatabaseSync(file, { readOnly: true });
    try {
      expect(db.prepare("SELECT canonical_url,source_id,publisher_id,stage FROM source_item ORDER BY canonical_url").all()).toEqual([
        { canonical_url: rejected.url, source_id: mit.source.id, publisher_id: mit.publisher.id, stage: "rejected" },
        { canonical_url: english.url, source_id: mit.source.id, publisher_id: mit.publisher.id, stage: "ready" },
        { canonical_url: czech.url, source_id: science.source.id, publisher_id: science.publisher.id, stage: "ready" },
        { canonical_url: incomplete.url, source_id: science.source.id, publisher_id: science.publisher.id, stage: "held" },
      ]);
      expect(db.prepare("SELECT id,enabled,config_revision,notes FROM publisher ORDER BY id").all()).toEqual(expect.arrayContaining(
        [science, mit].map(pilot => ({ id: pilot.publisher.id, enabled: 1, config_revision: 3, notes: "fixture operator note" })),
      ));
      expect(db.prepare("SELECT count(*) AS n FROM source WHERE kind='link' AND enabled=1").get()?.n).toBe(0);
    } finally { db.close(); }
    expect(new Set(requests.map(url => new URL(url).hostname))).toEqual(hosts);
    for (const url of [english.url, english.image, czech.url, czech.image, incomplete.url]) {
      expect(requests.filter(request => request === url)).toHaveLength(1);
    }
    expect(requests).not.toContain(rejected.url);
    expect(calls.filter(({ schema }) => schema === "editorial_full_v2").map(({ input }) =>
      [input.language, input.paragraphs])).toEqual(expect.arrayContaining([["en", english.paragraphs], ["cs", czech.paragraphs]]));
    expect(calls.filter(({ schema }) => schema.startsWith("article_")).map(({ schema }) => schema))
      .toEqual(["article_edition_v2", "article_editioncheck_v2", "article_edition_v2", "article_editioncheck_v2"]);

    if (process.env.DOBROVINKY_NEWS_HTTP_TEST === "1") {
      const now = Date.now();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      const workspace = await copyForMobileTest();
      try {
        expect(await processExit(nextProcess(workspace.app, ["build", "--webpack"]))).toBe(0);
        const server = await startMobileTestServer(workspace.app, await fixturePort(), {
          DOBROVINKY_LOCAL_DB: file, DOBROVINKY_LOCAL_FIXTURE_TIME: String(now),
          DOBROVINKY_CURSOR_SECRET: randomBytes(32).toString("base64url"),
          DOBROVINKY_LOCAL_MEDIA_DIR: join(mediaDir, bucket), DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN: deliveryOrigin,
        });
        try {
          const fetchText = async (path: string) => {
            const response = await realFetch(server.url + path);
            expect(response.status).toBe(200);
            return response.text();
          };
          const home = await fetchText("/");
          for (const text of [czech.headline, "Vědci popsali další výsledky společného výzkumu.", translated.headline, translated.perex]) expect(home).toContain(text);
          for (const story of [rejected, incomplete, unrelated]) expect(home).not.toContain(story.headline);
          for (const publicArticle of publicArticles) {
            if (!publicArticle) throw new Error("No released article");
            const source = publicArticle.original ? english : czech;
            const detail = await fetchText("/clanek/" + publicArticle.slug);
            for (const text of [source.url, source.byline, source.credit, ...source.paragraphs, publicArticle.publisher.name]) {
              expect(detail).toContain(text);
            }
            if (publicArticle.original) {
              expect(detail).toContain("Jazyk článku");
              for (const text of Object.values(translated)) expect(detail).toContain(text);
            } else expect(detail).not.toContain("Jazyk článku");
            const lead = publicArticle.image.renditions.find(rendition => rendition.role === "article-lead")!;
            const imagePath = `/media/${lead.digest}/article-lead.webp`;
            expect(detail).toContain(imagePath);
            const rendered = await realFetch(server.url + imagePath);
            expect(rendered.status).toBe(200);
            expect(rendered.headers.get("content-type")).toBe("image/webp");
            expect((await sharp(Buffer.from(await rendered.arrayBuffer())).metadata()).width).toBe(lead.width);
          }
        } finally { await server.stop(); }
      } finally { await workspace.cleanup(); }
    }
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  }
});
