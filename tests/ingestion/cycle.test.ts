import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import { pilots } from "../../lib/ingestion/sources";
import type { Dispatch } from "../../lib/ingestion/fetch";
import { createIngestion, seedSources } from "../../worker/ingestion/cycle";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const [science, mit, upworthy] = pilots;
const minute = 60_000;
const startTime = 1_800_000_000_000;
const ok = (type: string, value: string, headers: Record<string, string> = {}) => reply(200, { "content-type": type, ...headers }, value);
const reply = (status: number, headers: Record<string, string> = {}, value = "") =>
  Promise.resolve({ status, headers, body: (async function* () { yield Buffer.from(value); })() });
const scienceUrl = "https://sciencemag.cz/garden-telescope/";
const mitUrl = "https://news.mit.edu/2026/new-telescope-1101";
const secondUrl = "https://sciencemag.cz/quiet-museum/";
const imageUrl = "https://sciencemag.cz/wp-content/uploads/telescope.jpg";
const long = "Several observers assembled their own instrument and left detailed notes for everyone who used the community garden. Careful measurements from a nearby observatory confirmed their records the following week.";
const finish = "The library printed the instructions and marked the calendar with moonless evenings. Future visitors will be able to follow the same directions and verify the original set of observations for themselves.";
const rss = (items: string) => `<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>${items}</channel></rss>`;
const item = (link: string, title: string, category: string) =>
  `<item><link>${link}</link><title>${title}</title><category>${category}</category><description>${long}</description>
   <media:thumbnail url="${imageUrl}"/></item>`;
const scienceFeed = rss(item(scienceUrl, "Garden telescope opens to visitors", "Věda") +
  item(scienceUrl + "?utm_source=duplicate", "Garden telescope opens to visitors", "Věda") +
  item(secondUrl, "Museum catalogues paper instruments", "Historie"));
const scienceArticle = (url: string, partial = false) =>
  `<html lang="cs"><head><link rel="canonical" href="${url}"></head><body><article id="the-post"><h1>Telescope notes</h1>
   <div class="entry"><p>${long}</p><figure><img src="${imageUrl}"><figcaption>Photo: Fixture Creator</figcaption></figure>
   <p>${finish}</p>${partial ? "<p>Subscribe to continue reading</p>" : ""}</div></article></body></html>`;

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-ingestion-"));
  dirs.push(dir);
  const target = { kind: "local" as const, filename: join(dir, "ingestion.sqlite") };
  let now = startTime;
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const advance = (ms: number) => { now += ms; };
  const migrator = createMigrator(target, clock.now);
  await migrator.migrate();
  migrator.close();
  const open = () => createWriter(target, { clock: clock.now });
  const writer = open();
  const tick = (dispatch: Dispatch, current = writer, owner = "fixture-worker") =>
    createIngestion({ writer: current, clock, dispatch, resolve: async () => ["93.184.216.34"], timeoutMs: 25, owner }).tick();
  const enable = async (source: typeof science) => {
    await writer.putPublisher({ ...source.publisher, enabled: true, revision: 2 });
    await writer.putSource({ ...source.source, enabled: true, revision: 2 });
  };
  const accepted = async () => {
    const f = (await writer.claim({ job: "fixture-editor", owner: "tests", ttlMs: minute, dueAt: now }))!;
    for (const item of await writer.listStageItems("prefiltered", now)) {
      await writer.commitStage(f, {
        itemId: item.id, expectedStage: item.stage, expectedRevision: item.revision, inputDigest: item.inputDigest,
        result: { kind: "summary", review: { id: "review-" + item.id, rubricVersion: "fixture", promptVersion: "fixture",
          model: "recorded", schemaVersion: 1, attempt: 0, stress: 0, interest: 4, novelty: 3, credibility: 4, confidence: 0.9,
          flags: [], tags: [], reasons: [], rawDecision: "pass", decision: "pass" } },
      });
    }
    await writer.finishClaim(f, "success", 0);
  };
  return { writer, open, clock, tick, advance, enable, accepted };
}

it("coalesces ticks and commits independent failed/empty feeds, duplicates, and conditional 304", async () => {
  const db = await setup();
  try {
    await seedSources(db.writer);
    expect(await db.writer.listDueSources(db.clock.now())).toEqual([]);
    await db.enable(science);
    await db.enable(mit);
    await db.enable(upworthy);
    let conditional = false;
    const fixture: Dispatch = ({ url, headers }) => {
      if (url.pathname === "/robots.txt") return ok("text/plain", "User-agent: *\nDisallow:");
      if (url.hostname === "news.mit.edu") return ok("application/rss+xml", "<rss><channel>");
      if (url.hostname === "www.upworthy.com") return ok("application/rss+xml", rss(""));
      if (headers["if-none-match"] === '"recorded"' && headers["if-modified-since"] === "Sat, 28 Nov 2026 00:00:00 GMT") {
        conditional = true;
        return reply(304);
      }
      return ok("application/rss+xml", scienceFeed, { etag: '"recorded"', "last-modified": "Sat, 28 Nov 2026 00:00:00 GMT" });
    };
    expect(await db.tick(fixture)).toMatchObject({ status: "ran", polled: 2, pollFailures: 1 });
    const first = await db.writer.listStageItems("prefiltered", db.clock.now());
    expect(first.map(item => item.canonicalUrl).sort()).toEqual([scienceUrl, secondUrl].sort());
    expect(await db.writer.getPollState(mit.source.id)).toMatchObject({ watermark: 0, failures: 1 });
    expect(await db.writer.getPollState(upworthy.source.id)).toMatchObject({ watermark: 1, failures: 0 });
    expect(await db.tick(fixture)).toEqual({ status: "coalesced" });
    db.advance(15 * minute);
    await db.tick(fixture);
    expect(conditional).toBe(true);
    expect(await db.writer.listStageItems("prefiltered", db.clock.now())).toEqual(first);
    db.advance(15 * minute);
    await db.tick(({ url }) => url.pathname === "/robots.txt" ? ok("text/plain", "") : ok("application/rss+xml", scienceFeed));
    expect(await db.writer.listStageItems("prefiltered", db.clock.now())).toEqual(first);
  } finally { db.writer.close(); }
});

it("fetches only passed summaries, persists figures, and holds partial text without replay", async () => {
  const db = await setup();
  try {
    await db.enable(science);
    const articles: string[] = [];
    const fixture: Dispatch = ({ url }) => {
      if (url.pathname === "/robots.txt") return ok("text/plain", "");
      if (url.pathname === "/feed/") return ok("application/rss+xml", scienceFeed);
      articles.push(url.href);
      return ok("text/html", scienceArticle(url.href, url.href === secondUrl));
    };
    await db.tick(fixture);
    expect(articles).toEqual([]);
    await db.accepted();
    db.advance(15 * minute);
    expect(await db.tick(fixture)).toMatchObject({ extracted: 1, held: 1 });
    expect(articles.sort()).toEqual([scienceUrl, secondUrl].sort());
    const [complete] = await db.writer.listStageItems("extracted", db.clock.now());
    const extraction = await db.writer.getCurrentExtraction(complete.id, complete.inputDigest);
    expect(extraction).toMatchObject({
      figures: [{ url: imageUrl, caption: "Photo: Fixture Creator", credit: "Fixture Creator", lead: false }],
      paragraphs: [long, finish], outcome: "clean",
    });
    expect(await db.writer.listStageItems("held", db.clock.now())).toMatchObject([{ reason: "partial-extraction" }]);
    db.advance(15 * minute);
    await db.tick(fixture);
    expect(articles).toHaveLength(2);
  } finally { db.writer.close(); }
});

it("recovers an interrupted reservation without a GET and preserves Retry-After across writers", async () => {
  const db = await setup();
  try {
    await db.enable(science);
    const seedFixture: Dispatch = ({ url }) => url.pathname === "/robots.txt" ? ok("text/plain", "") : ok("application/rss+xml", scienceFeed);
    await db.tick(seedFixture);
    await db.accepted();
    db.advance(15 * minute);
    const item = (await db.writer.listStageItems("summary-passed", db.clock.now())).find(i => i.canonicalUrl === scienceUrl)!;
    const f = (await db.writer.claim({ job: "ingestion", owner: "interrupted", ttlMs: 100, dueAt: db.clock.now() }))!;
    await db.writer.reserveArticleFetch(f, item);
    expect(await db.tick(seedFixture)).toEqual({ status: "coalesced" });
    db.advance(101);
    await expect(db.writer.heartbeat(f, minute)).rejects.toThrow(/lease|fence/i);
    const articleCalls: string[] = [];
    const fixture: Dispatch = ({ url }) => {
      if (url.pathname === "/robots.txt") return ok("text/plain", "");
      if (url.pathname === "/feed/") return ok("application/rss+xml", scienceFeed);
      articleCalls.push(url.href);
      return reply(503, { "retry-after": String(25 * 60 * 60) });
    };
    const fresh = db.open();
    try {
      await db.tick(fixture, fresh, "replacement");
      expect(articleCalls).toEqual([secondUrl]);
      expect((await fresh.listStageItems("held", db.clock.now())).map(i => i.reason).sort())
        .toEqual(["article-fetch-interrupted", "http-503"]);
    } finally { fresh.close(); }
    db.advance(15 * minute);
    const another = db.open();
    try {
      let calls = 0;
      await db.tick(() => { calls++; return reply(503); }, another, "another");
      expect(calls).toBe(0);
      expect((await another.getPollState(science.source.id))!.nextDueAt).toBeGreaterThan(db.clock.now() + 24 * 60 * minute);
    } finally { another.close(); }
  } finally { db.writer.close(); }
});

it("times out a source and never lets a disabled discovery policy authorize an article", async () => {
  const db = await setup();
  try {
    await db.enable(science);
    await db.enable(mit);
    await db.tick(({ url }) => {
      if (url.pathname === "/robots.txt") return ok("text/plain", "");
      if (url.href === mit.source.url) return new Promise(() => {});
      if (url.href === science.source.url) return ok("text/xml", scienceFeed);
      throw new Error("Unexpected fixture URL " + url.href);
    });
    expect((await db.writer.getPollState(mit.source.id))?.failures).toBe(1);
    await db.accepted();
    const f = (await db.writer.claim({ job: "fixture-off", owner: "tests", ttlMs: minute, dueAt: db.clock.now() }))!;
    await db.writer.withdraw(f, { requestId: "fixture-off", actor: "fixture", targetKind: "source", targetId: science.source.id, reason: "test" });
    await db.writer.finishClaim(f, "success", 0);
    expect(await db.writer.getEnabledDiscoverySource(science.source.id)).toBeNull();
    expect(await db.writer.listStageItems("summary-passed", db.clock.now())).toEqual([]);
    db.advance(15 * minute);
    const calls: string[] = [];
    await db.tick(({ url }) => {
      calls.push(url.href);
      return url.pathname === "/robots.txt" ? ok("text/plain", "") : ok("text/xml", rss(item(mitUrl, "Observatory builds small telescope", "Research")));
    });
    expect(calls.every(url => new URL(url).hostname === "news.mit.edu")).toBe(true);
  } finally { db.writer.close(); }
});

it("uses the same 15-minute feed slots despite request latency", async () => {
  const db = await setup();
  try {
    await db.enable(science);
    const calls: number[] = [];
    const fixture: Dispatch = ({ url }) => {
      if (url.pathname === "/robots.txt") return ok("text/plain", "");
      calls.push(Math.floor((db.clock.now() - startTime) / (15 * minute)));
      db.advance(17);
      return ok("text/xml", rss(""));
    };
    for (let slot = 0; slot < 6; slot++) {
      db.advance(startTime + slot * 15 * minute - db.clock.now());
      await db.tick(fixture);
    }
    expect(calls).toEqual([0, 1, 2, 3, 4, 5]);
    expect((await db.writer.getPollState(science.source.id))?.nextDueAt).toBe(startTime + 90 * minute);
  } finally { db.writer.close(); }
});

it("makes bounded feed and article progress at the default period under a durable 30-second crawl delay", async () => {
  const db = await setup();
  try {
    await db.enable(science);
    const calls: Array<{ url: string; at: number }> = [];
    const fixture: Dispatch = ({ url }) => {
      calls.push({ url: url.href, at: db.clock.now() });
      if (url.pathname === "/robots.txt") return ok("text/plain", "User-agent: *\nCrawl-delay: 30");
      if (url.pathname === "/feed/") return ok("text/xml", scienceFeed);
      return ok("text/html", scienceArticle(url.href));
    };
    await db.tick(fixture);
    db.advance(15 * minute);
    await db.tick(fixture);
    await db.accepted();
    const waiting = await db.writer.listStageItems("summary-passed", db.clock.now());
    expect(waiting).toHaveLength(2);
    expect(await db.writer.getArticleFetchAttempt(waiting[0].id)).toBeNull();

    for (let index = 0; index < 5; index++) {
      db.advance(15 * minute);
      const restarted = db.open();
      try {
        const result = await db.tick(fixture, restarted, "paced-worker");
        expect(result).toMatchObject({ status: "ran", pollFailures: 0 });
        if (index === 0) {
          const pacedAt = db.clock.now() + 30_000;
          expect(await restarted.listStageItems("summary-passed", pacedAt - 1)).toEqual([]);
          expect(await restarted.listStageItems("summary-passed", pacedAt)).toMatchObject([
            { reason: "origin-delay" }, { reason: "origin-delay" },
          ]);
          for (const queued of waiting) expect(await restarted.getArticleFetchAttempt(queued.id)).toBeNull();
        }
      } finally { restarted.close(); }
    }
    const articleCalls = calls.filter(call => call.url === scienceUrl || call.url === secondUrl);
    expect(articleCalls.map(call => call.url).sort()).toEqual([scienceUrl, secondUrl].sort());
    expect(Math.max(...articleCalls.map(call => call.at))).toBeLessThanOrEqual(startTime + 6 * 15 * minute + minute);
    expect(calls.filter(call => call.url === science.source.url).length).toBeGreaterThanOrEqual(3);
    expect(calls.slice(1).every((call, index) => call.at - calls[index].at >= 30_000)).toBe(true);
    expect(await db.writer.listStageItems("extracted", db.clock.now())).toHaveLength(2);
    expect((await db.writer.getEnabledDiscoverySource(science.source.id))?.periodMs).toBe(15 * minute);
  } finally { db.writer.close(); }
});

it("retains the expired robots pacing floor after reopening without using the old permission", async () => {
  const db = await setup();
  const origin = new URL(science.source.url).origin;
  const elapsed = 24 * 60 * minute;
  try {
    await db.enable(science);
    const setupFence = (await db.writer.claim({ job: "robots-fixture", owner: "tests", ttlMs: minute, dueAt: db.clock.now() }))!;
    await db.writer.beginIngestionRequest(setupFence, origin, 3000);
    await db.writer.cacheIngestionRobots(setupFence, origin, "User-agent: *\nCrawl-delay: 3600\nDisallow: /feed/");
    await db.writer.finishClaim(setupFence, "success", 1);
    db.advance(elapsed - 1000);
    const lastRequest = db.clock.now();
    const newFence = (await db.writer.claim({ job: "robots-fixture", owner: "tests", ttlMs: minute, dueAt: lastRequest }))!;
    await db.writer.beginIngestionRequest(newFence, origin, 3_600_000);
    await db.writer.finishClaim(newFence, "success", 1);
  } finally { db.writer.close(); }
  db.advance(2000);
  const starts: Array<{ url: string; at: number }> = [];
  const fixture: Dispatch = ({ url }) => {
    starts.push({ url: url.href, at: db.clock.now() });
    return url.pathname === "/robots.txt" ? ok("text/plain", "User-agent: *\nAllow: /") : ok("text/xml", rss(""));
  };
  const fresh = db.open();
  try {
    await db.tick(fixture, fresh, "robots-restarted");
    expect(starts).toEqual([]);
    const eligible = startTime + elapsed - 1000 + 3_600_000;
    expect((await fresh.getPollState(science.source.id))?.nextDueAt).toBe(eligible);
    db.advance(startTime + elapsed + 3_600_000 - db.clock.now());
    await db.tick(fixture, fresh, "robots-restarted");
    expect(starts.map(call => call.url)).toEqual([origin + "/robots.txt", science.source.url]);
    expect(starts[0].at).toBeGreaterThanOrEqual(eligible);
  } finally { fresh.close(); }
});

it("keeps an enabled source's publisher-off feed and article routes dark", async () => {
  const db = await setup();
  try {
    await db.enable(science);
    const f = (await db.writer.claim({ job: "fixture-publisher-off", owner: "tests", ttlMs: minute, dueAt: db.clock.now() }))!;
    await db.writer.withdraw(f, { requestId: "publisher-off", actor: "fixture", targetKind: "publisher",
      targetId: science.publisher.id, reason: "test" });
    await db.writer.finishClaim(f, "success", 0);
    expect((await db.writer.getEnabledDiscoverySource(science.source.id))?.enabled).toBe(true);
    const calls: string[] = [];
    await db.tick(({ url }) => { calls.push(url.href); return reply(200); });
    expect(calls).toEqual([]);
  } finally { db.writer.close(); }
});
