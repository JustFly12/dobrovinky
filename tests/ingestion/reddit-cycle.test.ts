import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import type { Dispatch } from "../../lib/ingestion/fetch";
import { pilots } from "../../lib/ingestion/sources";
import { createIngestion, seedSources } from "../../worker/ingestion/cycle";

const listingUrl = "https://oauth.reddit.com/r/UpliftingNews/new?limit=100&raw_json=1";
const tokenUrl = "https://www.reddit.com/api/v1/access_token";
const publisherUrl = "https://news.mit.edu/2026/library-garden-telescope-1101";
const publisherImage = "https://news.mit.edu/sites/default/files/telescope.jpg";
const commentUrl = "https://www.reddit.com/r/UpliftingNews/comments/fixture1/library_telescope/";
const listingAt = Date.parse("2026-11-29T08:13:52Z");
const articleAt = Date.parse("2026-11-28T15:00:00Z");
const paragraph1 = "Several observers assembled their own instrument and left detailed notes for everyone who used the community garden. Careful measurements from a nearby observatory confirmed their records the following week.";
const paragraph2 = "The library printed the instructions and marked the calendar with moonless evenings. Future visitors will be able to follow the same directions and verify the original set of observations for themselves.";
const mit = pilots.find(pilot => pilot.publisher.id === "mit-news")!;
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function response(status: number, type: string, value: string, headers: Record<string, string> = {}) {
  return Promise.resolve({ status, headers: { "content-type": type, ...headers },
    body: (async function* () { yield Buffer.from(value); })() });
}
function json(value: unknown) { return response(200, "application/json", JSON.stringify(value)); }
const post = (overrides = {}) => ({ kind: "t3", data: {
  name: "t3_fixture1", id: "fixture1", title: "A telescope for a library garden",
  subreddit: "UpliftingNews", permalink: new URL(commentUrl).pathname, created_utc: listingAt / 1000, score: 42,
  url: publisherUrl + "?utm_source=reddit", is_self: false, is_video: false, over_18: false,
  stickied: false, ...overrides,
} });
const listing = (...children: ReturnType<typeof post>[]) => ({ kind: "Listing", data: { children } });
const publisherPage = `<html lang="en"><head><link rel="canonical" href="${publisherUrl}">
  <meta property="article:published_time" content="2026-11-28T15:00:00Z">
  <meta name="author" content="Fixture Author"></head><body><main><h1>Library builds a community telescope</h1>
  <div class="news-article--dek">Library volunteers record how they assembled a new observing tool.</div>
  <div class="paragraph--type--content-block-text"><p>${paragraph1}</p>
  <figure><img src="${publisherImage}"><figcaption>Photo: Fixture Photographer</figcaption></figure>
  <p>${paragraph2}</p></div></main></body></html>`;

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-reddit-"));
  dirs.push(dir);
  const target = { kind: "local" as const, filename: join(dir, "ingestion.sqlite") };
  let now = Date.parse("2026-11-29T09:00:00Z");
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const migrator = createMigrator(target, clock.now);
  await migrator.migrate();
  migrator.close();
  const writer = createWriter(target, { clock: clock.now });
  await seedSources(writer);
  const enable = async (enabled = true) => {
    await writer.putPublisher({ ...mit.publisher, revision: 2, enabled: true });
    await writer.putSource({ id: "reddit-r-upliftingnews-oauth", adapterKey: "reddit-oauth", adapterVersion: "reddit-oauth/1",
      kind: "link", url: listingUrl, language: "en", attribution: "r/UpliftingNews", revision: 2, enabled,
      categories: ["UpliftingNews"], hostPaths: [new URL(listingUrl).origin + new URL(listingUrl).pathname, "https://news.mit.edu/"] });
  };
  const tick = (dispatch: Dispatch, authorized = true) => createIngestion({ writer, clock, dispatch,
    resolve: async () => ["93.184.216.34"], redditOAuth: authorized ? { clientId: "fixture-id", clientSecret: "fixture-proof", username: "fixture-user" } : undefined,
  }).tick();
  return { writer, clock, enable, tick, advance: () => { now += 900_000; } };
}

it("runs the regular OAuth tick, then fetches the complete publisher original after summary approval with its feed disabled", async () => {
  const db = await setup();
  try {
    const requests: { url: string; auth?: string; method?: string; body?: string }[] = [];
    await db.enable();
    let repost = false;
    const dispatch: Dispatch = request => {
      const { url, headers } = request;
      requests.push({ url: url.href, auth: headers.authorization, method: request.method, body: request.body });
      if (url.href === tokenUrl || url.href === listingUrl) {
        expect(headers["user-agent"]).toBe("server:dobrovinky.cz:v1.0 (by /u/fixture-user)");
      }
      if (url.href === tokenUrl) return json({ token_type: "bearer", access_token: "fixture-bearer", expires_in: 3600 });
      if (url.href === listingUrl) return json(repost ? listing(post({ name: "t3_fixture2", id: "fixture2", title: "Reposted headline",
        permalink: "/r/UpliftingNews/comments/fixture2/repost/", created_utc: listingAt / 1000 + 500 }))
        : listing(post(), post({ id: "wrong", subreddit: "Elsewhere" }), post({ url: "https://www.reddit.com/r/UpliftingNews" }),
          post({ url: "https://www.youtube.com/watch?v=fixture" }), post({ url: "http://news.mit.edu/path" }), post({ stickied: true })));
      if (url.pathname === "/robots.txt") return response(200, "text/plain", "User-agent: *\nAllow: /");
      expect(url.href).toBe(publisherUrl);
      return response(200, "text/html", publisherPage);
    };
    expect(await db.tick(dispatch)).toMatchObject({ polled: 1, pollFailures: 0, extracted: 0 });
    const queued = await db.writer.listStageItems("prefiltered", db.clock.now());
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ sourceId: "reddit-r-upliftingnews-oauth", publisherId: "mit-news",
      canonicalUrl: publisherUrl, externalId: "t3_fixture1", discoveryUrl: commentUrl, discoveryPublishedAt: listingAt,
      publishedAt: null, headline: "A telescope for a library garden", score: 42, leadUrl: null });
    expect(await db.writer.getEnabledDiscoverySource(mit.source.id)).toBeNull();
    expect(requests).toEqual([
      { url: tokenUrl, auth: "Basic " + Buffer.from("fixture-id:fixture-proof").toString("base64"), method: "POST",
        body: "grant_type=client_credentials" },
      { url: listingUrl, auth: "Bearer fixture-bearer" },
    ]);
    const item = queued[0];
    const fence = (await db.writer.claim({ job: "fixture-editor", owner: "test", ttlMs: 60_000, dueAt: db.clock.now() }))!;
    await db.writer.commitStage(fence, { itemId: item.id, expectedStage: item.stage, expectedRevision: item.revision,
      inputDigest: item.inputDigest, result: { kind: "summary", review: { id: "fixture-summary", rubricVersion: "fixture", promptVersion: "fixture",
        model: "recorded", schemaVersion: 1, attempt: 0, stress: 0, interest: 4, novelty: 3, credibility: 4, confidence: 0.9,
        flags: [], tags: [], reasons: [], rawDecision: "pass", decision: "pass" } } });
    await db.writer.finishClaim(fence, "success", 1);
    db.advance();
    repost = true;
    expect(await db.tick(dispatch)).toMatchObject({ polled: 1, pollFailures: 0, extracted: 1 });
    const extracted = await db.writer.listStageItems("extracted", db.clock.now());
    expect(extracted).toHaveLength(1);
    expect(extracted[0]).toMatchObject({ id: item.id, externalId: "t3_fixture1", discoveryPublishedAt: listingAt });
    expect(await db.writer.getCurrentExtraction(item.id, extracted[0].inputDigest)).toMatchObject({
      sourceUrl: publisherUrl, publishedAt: articleAt, byline: "Fixture Author", headline: "Library builds a community telescope",
      paragraphs: [paragraph1, paragraph2], figures: [{ url: publisherImage, credit: "Fixture Photographer" }],
    });
    expect(requests.filter(request => request.url.includes("news.mit.edu"))).toEqual([
      { url: "https://news.mit.edu/robots.txt" }, { url: publisherUrl },
    ]);
  } finally { db.writer.close(); }
});

it("fails closed without OAuth config and never forwards credentials when the token route redirects", async () => {
  const db = await setup();
  try {
    await db.enable();
    const visited: string[] = [];
    const dispatch: Dispatch = ({ url }) => {
      visited.push(url.href);
      return response(302, "text/html", "", { location: "https://news.mit.edu/" });
    };
    expect(await db.tick(dispatch, false)).toMatchObject({ polled: 0, pollFailures: 1 });
    expect(visited).toEqual([]);
    db.advance();
    expect(await db.tick(dispatch)).toMatchObject({ polled: 0, pollFailures: 1 });
    expect(visited).toEqual([tokenUrl]);
    expect(await db.writer.listStageItems("prefiltered", db.clock.now())).toEqual([]);
  } finally { db.writer.close(); }
});

it("keeps the legacy RSS entry disabled and does not poll either Reddit path after seeding", async () => {
  const db = await setup();
  try {
    expect(await db.writer.getPollState("reddit-r-upliftingnews")).toMatchObject({ failures: 0, watermark: 0 });
    const visited: string[] = [];
    expect(await db.tick(({ url }) => {
      visited.push(url.href);
      return response(403, "text/html", "Restricted");
    })).toMatchObject({ polled: 0, pollFailures: 0 });
    expect(visited).toEqual([]);
  } finally { db.writer.close(); }
});

it("backs off on 429 after a denied listing, without falling back to Reddit HTML or RSS", async () => {
  const db = await setup();
  try {
    await db.enable();
    let status = 403;
    const visited: string[] = [];
    const dispatch: Dispatch = ({ url }) => {
      visited.push(url.href);
      if (url.href === tokenUrl) return json({ token_type: "bearer", access_token: "fixture-bearer", expires_in: 3600 });
      return response(status, "text/html", "Restricted", { "retry-after": "7200" });
    };
    expect(await db.tick(dispatch)).toMatchObject({ polled: 0, pollFailures: 1 });
    expect(await db.writer.getPollState("reddit-r-upliftingnews-oauth")).toMatchObject({ failures: 1, watermark: 0 });
    status = 429;
    db.advance();
    expect(await db.tick(dispatch)).toMatchObject({ polled: 0, pollFailures: 1 });
    expect(await db.writer.getIngestionOrigin("https://oauth.reddit.com")).toMatchObject({ retryAt: db.clock.now() + 7_200_000 });
    db.advance();
    expect(await db.tick(dispatch)).toMatchObject({ polled: 0, pollFailures: 0 });
    expect(visited).toEqual([tokenUrl, listingUrl, tokenUrl, listingUrl]);
    expect(await db.writer.listStageItems("prefiltered", db.clock.now())).toEqual([]);
  } finally { db.writer.close(); }
});

it("records a malformed listing as a failed poll and preserves existing items", async () => {
  const db = await setup();
  try {
    await db.enable();
    let payload: unknown = listing(post());
    const dispatch: Dispatch = ({ url }) => url.href === tokenUrl
      ? json({ token_type: "bearer", access_token: "fixture-bearer", expires_in: 3600 }) : json(payload);
    expect(await db.tick(dispatch)).toMatchObject({ polled: 1, pollFailures: 0 });
    const first = await db.writer.listStageItems("prefiltered", db.clock.now());
    payload = { kind: "Listing", data: { children: ["fixture-invalid"] } };
    db.advance();
    expect(await db.tick(dispatch)).toMatchObject({ polled: 0, pollFailures: 1 });
    expect(await db.writer.getPollState("reddit-r-upliftingnews-oauth")).toMatchObject({ failures: 1, watermark: 1 });
    expect(await db.writer.listStageItems("prefiltered", db.clock.now())).toEqual(first);
  } finally { db.writer.close(); }
});
