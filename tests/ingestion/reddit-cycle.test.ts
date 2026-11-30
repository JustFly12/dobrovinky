import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import { createSafeFetch } from "../../lib/ingestion/fetch";
import type { Dispatch } from "../../lib/ingestion/fetch";
import { imageFetchScope, linkPublisher, pilots, redditOAuthSource } from "../../lib/ingestion/sources";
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
  const enable = async (enabled = true, extraPaths: string[] = []) => {
    await writer.putPublisher({ ...mit.publisher, revision: 2, enabled: true });
    await writer.putSource({ ...redditOAuthSource, revision: 2, enabled, hostPaths: [...redditOAuthSource.hostPaths!, ...extraPaths] });
  };
  const tick = (dispatch: Dispatch, authorized = true, resolve: (hostname: string) => Promise<string[]> = async () => ["93.184.216.34"]) => createIngestion({ writer, clock, dispatch,
    resolve, redditOAuth: authorized ? { clientId: "fixture-id", clientSecret: "fixture-proof", username: "fixture-user" } : undefined,
  }).tick();
  return { writer, clock, enable, tick, target, advance: () => { now += 900_000; } };
}

const externalPost = (id: string, url: string) => post({
  id, name: "t3_" + id, permalink: "/r/UpliftingNews/comments/" + id + "/garden/", url,
});

it("retains diverse public destinations, deduplicates tracking variants and holds unsupported or disabled publishers", async () => {
  const db = await setup();
  try {
    await db.enable();
    await db.writer.putPublisher({ id: "local-off", domain: "disabled.example.org", name: "Fixture Disabled", language: "en", revision: 1 });
    const calls: string[] = [];
    expect(await db.tick(({ url }) => {
      calls.push(url.href);
      if (url.href === tokenUrl) return json({ token_type: "bearer", access_token: "fixture-bearer", expires_in: 3600 });
      return json(listing(
        externalPost("garden1", "https://news.example.org/garden/?item=15&utm_source=reddit#top"),
        externalPost("repost1", "https://news.example.org/garden/?item=15"),
        externalPost("garden2", "https://other.example.org/post/15"),
        externalPost("legacyhttp", "http://legacy.example.org:80/community/gardens?year=2026"),
        externalPost("legacyport", "http://legacy.example.org:443/community/gardens"),
        externalPost("video1", "https://www.youtube.com/watch?v=fixture"),
        externalPost("off1", "https://disabled.example.org/garden/"),
        externalPost("private1", "https://127.0.0.1/garden/"),
        externalPost("social1", "https://www.reddit.com/r/UpliftingNews/"),
      ));
    })).toMatchObject({ polled: 1, pollFailures: 0 });
    expect(calls).toEqual([tokenUrl, listingUrl]);
    const sql = new DatabaseSync(db.target.filename, { readOnly: true });
    try {
      const rows = sql.prepare(`SELECT i.external_id,i.canonical_url,i.stage,i.reason,p.id AS publisher,p.name,p.enabled
        FROM source_item i JOIN publisher p ON p.id=i.publisher_id ORDER BY i.external_id`).all();
      expect(rows).toEqual([
        { external_id: "t3_garden1", canonical_url: "https://news.example.org/garden/?item=15", stage: "prefiltered",
          reason: null, publisher: "reddit-host:news.example.org", name: "news.example.org", enabled: 1 },
        { external_id: "t3_garden2", canonical_url: "https://other.example.org/post/15", stage: "prefiltered",
          reason: null, publisher: "reddit-host:other.example.org", name: "other.example.org", enabled: 1 },
        { external_id: "t3_legacyhttp", canonical_url: "https://legacy.example.org/community/gardens?year=2026", stage: "prefiltered",
          reason: null, publisher: "reddit-host:legacy.example.org", name: "legacy.example.org", enabled: 1 },
        { external_id: "t3_off1", canonical_url: "https://disabled.example.org/garden/", stage: "held",
          reason: "discovery-publisher-disabled", publisher: "local-off", name: "Fixture Disabled", enabled: 0 },
        { external_id: "t3_video1", canonical_url: "https://www.youtube.com/watch?v=fixture", stage: "held",
          reason: "discovery-nonarticle", publisher: "reddit-host:www.youtube.com", name: "www.youtube.com", enabled: 1 },
      ]);
    } finally { sql.close(); }
  } finally { db.writer.close(); }
});

it("scopes generic article requests to their exact posted URL and holds restricted routes in the normal tick", async () => {
  const db = await setup();
  try {
    const root = "https://garden.example.org";
    const gated = "https://members.example.org";
    const altered = "https://altered.example.org";
    const robot = "https://robot.example.org";
    const redirected = "https://redirected.example.org";
    const privateOrigin = "https://private.example.org";
    const configured = "https://configured.example.org";
    await db.enable(true, [configured + "/permitted/"]);
    const originRequests: string[] = [];
    const dispatch: Dispatch = ({ url, headers, method }) => {
      if (url.href === tokenUrl) return json({ token_type: "bearer", access_token: "fixture-bearer", expires_in: 3600 });
      if (url.href === listingUrl) return json(listing(
        externalPost("cross1", root + "/garden/"),
        externalPost("login1", gated + "/garden/"),
        externalPost("alter1", altered + "/garden/?year=2026"),
        externalPost("robot1", robot + "/garden/"),
        externalPost("sub1", redirected + "/garden/"),
        externalPost("lan1", privateOrigin + "/garden/"),
        externalPost("hostrule1", configured + "/closed/garden/"),
      ));
      originRequests.push(url.href);
      expect(headers.authorization).toBeUndefined();
      expect(method).toBeUndefined();
      if (url.pathname === "/robots.txt") {
        if (url.origin === redirected) return response(302, "text/plain", "", { location: "/garden/policy.txt" });
        return response(200, "text/plain", url.origin === robot
          ? "User-agent: *\nDisallow: /garden/" : "User-agent: *\nAllow: /");
      }
      if (url.origin === root) return response(302, "text/html", "", { location: "https://elsewhere.example.org/garden/" });
      if (url.origin === altered) return response(302, "text/html", "", { location: "/garden/?year=2025" });
      return response(403, "text/html", "This article requires sign-in");
    };
    const resolve = async (host: string) => host === "private.example.org" ? ["93.184.216.34", "192.168.1.1"] : ["93.184.216.34"];
    expect(await db.tick(dispatch, true, resolve)).toMatchObject({ polled: 1, pollFailures: 0 });
    expect(originRequests).toEqual([]);
    const rows = await db.writer.listStageItems("prefiltered", db.clock.now());
    expect(rows).toHaveLength(6);
    const fence = (await db.writer.claim({ job: "fixture-editor", owner: "test", ttlMs: 60_000, dueAt: db.clock.now() }))!;
    for (const item of rows) {
      await db.writer.commitStage(fence, { itemId: item.id, expectedStage: item.stage, expectedRevision: item.revision,
        inputDigest: item.inputDigest, result: { kind: "summary", review: { id: "summary-" + item.id,
          rubricVersion: "fixture", promptVersion: "fixture", model: "recorded", schemaVersion: 1, attempt: 0,
          stress: 0, interest: 4, novelty: 3, credibility: 4, confidence: 0.9,
          flags: [], tags: [], reasons: [], rawDecision: "pass", decision: "pass" } } });
    }
    await db.writer.finishClaim(fence, "success", rows.length);
    db.advance();
    expect(await db.tick(dispatch, true, resolve)).toMatchObject({ polled: 1, pollFailures: 0, held: 6, extracted: 0, itemErrors: 0 });
    expect(originRequests.sort()).toEqual([
      root + "/robots.txt", root + "/garden/",
      gated + "/robots.txt", gated + "/garden/",
      altered + "/robots.txt", altered + "/garden/?year=2026",
      robot + "/robots.txt", redirected + "/robots.txt",
    ].sort());
    const held = await db.writer.listStageItems("held", db.clock.now());
    expect(Object.fromEntries(held.map(item => [item.externalId, item.reason]))).toEqual({
      t3_cross1: "route-denied", t3_login1: "http-403", t3_alter1: "route-denied", t3_robot1: "robots-denied",
      t3_sub1: "robots-unavailable", t3_lan1: "dns-address", t3_hostrule1: "discovery-route",
    });
  } finally { db.writer.close(); }
});

it("admits only the selected same-origin publisher raster and stops its redirects without changing the general gateway", async () => {
  const route = linkPublisher("https://garden.example.org/story/")!.route;
  const asset = "https://garden.example.org/assets/garden.jpg?width=900";
  const current = { paths: ["https://oauth.reddit.com/r/UpliftingNews/new"] };
  const scope = imageFetchScope(route, current, asset);
  const requests: string[] = [];
  let now = listingAt;
  const fetch = createSafeFetch({
    clock: { now: () => now, sleep: async ms => { now += ms; } }, resolve: async () => ["93.184.216.34"],
    dispatch: ({ url }) => {
      requests.push(url.href);
      if (url.pathname === "/robots.txt") return response(200, "text/plain", "User-agent: *\nAllow: /");
      return response(302, "image/jpeg", "", { location: "/assets/garden.jpg?width=200" });
    },
  });
  await expect(fetch("https://garden.example.org/assets/other.jpg", "raster", scope)).rejects.toMatchObject({ reason: "route-denied" });
  await expect(fetch("https://elsewhere.example.org/assets/garden.jpg", "raster",
    imageFetchScope(route, current, "https://elsewhere.example.org/assets/garden.jpg"))).rejects.toMatchObject({ reason: "route-denied" });
  await expect(fetch(asset, "raster", scope)).rejects.toMatchObject({ reason: "route-denied" });
  expect(requests).toEqual(["https://garden.example.org/robots.txt", asset]);
});

it("keeps a publisher disabled when its post-backup withdrawal is replayed before its first restored discovery", async () => {
  const db = await setup();
  const later = await setup();
  try {
    await db.enable();
    const snapshotFence = (await db.writer.claim({ job: "restoration", owner: "fixture", ttlMs: 60_000, dueAt: db.clock.now() }))!;
    const laterFence = (await later.writer.claim({ job: "operator", owner: "fixture", ttlMs: 60_000, dueAt: later.clock.now() }))!;
    const customDomain = "custom.example.org";
    await later.writer.putPublisher({ id: "operator-owned", domain: customDomain, name: "Custom Publisher", language: "en", revision: 1 });
    const customWithdrawal = await later.writer.withdraw(laterFence, {
      requestId: "custom-withdrawal", actor: "owner", targetKind: "publisher", targetId: "operator-owned", reason: "fixture",
    });
    await db.writer.beginRestoredIncarnation(snapshotFence, { withdrawals: [
      { requestId: "host-withdrawal", actor: "owner", targetKind: "publisher",
        targetId: "reddit-host:held.example.org", reason: "fixture" },
      customWithdrawal,
    ] });
    const calls: string[] = [];
    expect(await db.tick(({ url }) => {
      calls.push(url.href);
      if (url.href === tokenUrl) return json({ token_type: "bearer", access_token: "fixture-bearer", expires_in: 3600 });
      return json(listing(externalPost("restored1", "https://held.example.org/story/"),
        externalPost("restored2", "https://" + customDomain + "/story/")));
    })).toMatchObject({ polled: 1, pollFailures: 0, extracted: 0 });
    expect(calls).toEqual([tokenUrl, listingUrl]);
    expect(await db.writer.listStageItems("prefiltered", db.clock.now())).toEqual([]);
    await expect(db.writer.putPublisher({ id: "operator-owned", domain: customDomain, name: "Custom Publisher",
      language: "en", revision: 3, enabled: true })).rejects.toThrow(/withdrawn publisher/i);
    const sql = new DatabaseSync(db.target.filename, { readOnly: true });
    try {
      expect(sql.prepare(`SELECT p.domain,p.enabled,i.stage,i.reason FROM source_item i JOIN publisher p ON p.id=i.publisher_id
        ORDER BY p.domain`).all()).toEqual([customDomain, "held.example.org"].map(domain => ({
          domain, enabled: 0, stage: "held", reason: "discovery-publisher-disabled",
        })));
      expect(sql.prepare("SELECT count(*) AS n FROM public_article").get()?.n).toBe(0);
    } finally { sql.close(); }
  } finally { db.writer.close(); later.writer.close(); }
});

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
