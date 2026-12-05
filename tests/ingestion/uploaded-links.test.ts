import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import { pollIntervalMs, type Dispatch } from "../../lib/ingestion/fetch";
import { uploadedLinkSource } from "../../lib/ingestion/sources";
import { createIngestion, seedSources } from "../../worker/ingestion/cycle";
import { createRedditUploadServer, redditUploadPath } from "../../worker/ingestion/reddit-upload";
import { foreign, mit, publisherPage, reducedFeed } from "../editorial/fixtures/t501-replay";

const uploadedUrl = "https://garden.example.org/stories/a-seed-library";
const deniedUrl = "https://denied.example.org/stories/a-seed-library";
const body = `<!doctype html><html lang="en"><head><link rel="canonical" href="${uploadedUrl}"></head>
<body><main><article><h1>A seed library opens to the village</h1><div itemprop="articleBody">
<p>Gardeners compared how the seeds grew in two parts of the village and wrote down their findings. For each plant, they recorded when they sowed it and how much shade it received.</p>
<p>The public library will keep the first collection in its entrance hall. Visitors can borrow a packet with a printed planting guide, then return seeds after their garden has flowered.</p>
</div></article></main></body></html>`;

function response(type: string, value: string): ReturnType<Dispatch> {
  return Promise.resolve({ status: 200, headers: { "content-type": type },
    body: (async function* () { yield Buffer.from(value); })() });
}

async function setup() {
  const directory = mkdtempSync(join(tmpdir(), "dobrovinky-uploaded-links-"));
  const inbox = join(directory, "links");
  mkdirSync(join(inbox, "incoming"), { recursive: true });
  const filename = join(directory, "news.sqlite");
  const target = { kind: "local" as const, filename };
  let now = Date.parse("2026-11-29T20:15:00Z");
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const migrator = createMigrator(target, clock.now);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const writer = createWriter(target, { clock: clock.now });
  await seedSources(writer);
  await writer.putPublisher({ ...mit.publisher, revision: 2, enabled: true });
  await writer.putSource({ ...mit.source, revision: 2, enabled: true });
  const enable = () => writer.putSource({ ...uploadedLinkSource, revision: 2, enabled: true });
  const requests: string[] = [];
  let feed = reducedFeed(foreign);
  const dispatch: Dispatch = ({ url }) => {
    requests.push(url.href);
    if (url.pathname === "/robots.txt") {
      return response("text/plain", `User-agent: *\n${url.hostname === "denied.example.org" ? "Disallow: /" : "Allow: /"}\n`);
    }
    if (url.href === mit.source.url) return response("application/rss+xml", feed);
    if (url.href === uploadedUrl) return response("text/html", body);
    if (url.href === foreign.url) return response("text/html", publisherPage(foreign));
    throw new Error("Unrecorded request");
  };
  const ingestion = createIngestion({ writer, clock, uploadedLinkInbox: inbox, dispatch,
    resolve: async (host) => {
      if (![mit.publisher.domain, "garden.example.org", "denied.example.org"].includes(host)) throw new Error("Unrecorded host");
      return ["93.184.216.34"];
    },
  });
  const writeBatch = (payload: string) => {
    const name = `publisher-links-${createHash("sha256").update(payload).digest("hex")}.json`;
    writeFileSync(join(inbox, "incoming", name), payload);
    return name;
  };
  const rows = () => {
    const db = new DatabaseSync(filename, { readOnly: true });
    try { return db.prepare(`SELECT source_id,canonical_url,stage,reason,discovery_url,discovery_published_at
      FROM source_item ORDER BY source_id,canonical_url`).all(); }
    finally { db.close(); }
  };
  return { inbox, enable, requests, ingestion, writeBatch, rows, writer, clock, setFeed: (value: string) => { feed = value; },
    next: () => { now = (Math.floor(now / pollIntervalMs) + 1) * pollIntervalMs; },
    close: () => { writer.close(); rmSync(directory, { recursive: true, force: true }); } };
}

it("adds uploaded publishers to the existing intake tick and skips duplicates already in an RSS feed", async () => {
  const env = await setup();
  try {
    await env.enable();
    const payload = JSON.stringify([foreign.url, "https://garden.example.org/stories/" + "é".repeat(400),
      uploadedUrl + "?utm_source=feed", uploadedUrl, deniedUrl, "https://www.reddit.com/r/UpliftingNews/", "https://127.0.0.1/private"]);
    const file = env.writeBatch(payload);
    const invalid = env.writeBatch('{"wrong":true}');
    const wrongDigest = `publisher-links-${"0".repeat(64)}.json`;
    writeFileSync(join(env.inbox, "incoming", wrongDigest), payload);
    writeFileSync(join(env.inbox, "incoming", "temporary.part"), payload);
    expect(await env.ingestion.tick()).toMatchObject({
      status: "ran", polled: 1, pollFailures: 0, extracted: 1, held: 1,
      uploads: { processed: 1, rejected: 2, imported: 2, duplicates: 2, skipped: 3, errors: 0 },
    });
    expect(env.rows()).toEqual([
      { source_id: mit.source.id, canonical_url: foreign.url, stage: "prefiltered", reason: null,
        discovery_url: mit.source.url, discovery_published_at: null },
      { source_id: uploadedLinkSource.id, canonical_url: deniedUrl, stage: "held", reason: "robots-denied",
        discovery_url: null, discovery_published_at: null },
      { source_id: uploadedLinkSource.id, canonical_url: uploadedUrl, stage: "extracted", reason: null,
        discovery_url: null, discovery_published_at: null },
    ]);
    expect(env.requests).toEqual(expect.arrayContaining([mit.source.url, uploadedUrl, "https://denied.example.org/robots.txt"]));
    expect(env.requests).not.toContain(deniedUrl);
    expect(readFileSync(join(env.inbox, "processed", file), "utf8")).toBe(payload);
    expect(readdirSync(join(env.inbox, "rejected")).sort()).toEqual([invalid, wrongDigest].sort());
    expect(readdirSync(join(env.inbox, "incoming"))).toEqual(["temporary.part"]);
    env.writeBatch(payload);
    env.next();
    expect(await env.ingestion.tick()).toMatchObject({ uploads: { processed: 1, imported: 0, duplicates: 4 } });
    expect(env.rows()).toHaveLength(3);
    expect(env.requests.filter(url => url === uploadedUrl)).toHaveLength(1);
  } finally { env.close(); }
});

it("keeps a later RSS listing from queuing an exact URL already admitted from a file", async () => {
  const env = await setup();
  try {
    await env.enable();
    env.setFeed('<rss version="2.0"><channel><title>Fixture</title></channel></rss>');
    env.writeBatch(JSON.stringify([foreign.url]));
    expect(await env.ingestion.tick()).toMatchObject({ polled: 1, uploads: { imported: 1 } });
    env.setFeed(reducedFeed(foreign));
    env.next();
    expect(await env.ingestion.tick()).toMatchObject({ polled: 1 });
    expect(env.rows()).toMatchObject([{ source_id: uploadedLinkSource.id, canonical_url: foreign.url, stage: "extracted" }]);
  } finally { env.close(); }
});

it("imports an authenticated receiver batch through the ordinary scheduler and publisher gateway", async () => {
  const env = await setup();
  const token = "c".repeat(64);
  const server = createRedditUploadServer({ incoming: join(env.inbox, "incoming"),
    tokenDigest: createHash("sha256").update(token).digest() });
  try {
    await env.enable();
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${redditUploadPath}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify([uploadedUrl, foreign.url]),
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ links: 2, duplicate: false });
    expect(env.requests).toEqual([]);
    expect(env.rows()).toEqual([]);
    expect(await env.ingestion.tick()).toMatchObject({ uploads: { processed: 1, imported: 1, duplicates: 1 } });
    expect(env.rows()).toContainEqual(expect.objectContaining({ source_id: uploadedLinkSource.id, canonical_url: uploadedUrl,
      stage: "extracted" }));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    env.close();
  }
});

it("requires a file import to create an uploaded link and its provenance", async () => {
  const env = await setup();
  try {
    await env.enable();
    const now = env.clock.now();
    const fence = await env.writer.claim({ job: "test-authority", owner: "fixture", ttlMs: 2000, dueAt: now });
    expect(fence).not.toBeNull();
    const hash = createHash("sha256").update(uploadedUrl).digest("hex");
    await expect(env.writer.upsertItem(fence!, uploadedLinkSource.id, {
      id: hash, publisherId: mit.publisher.id, headline: "Distant title", canonicalUrl: uploadedUrl,
      language: "en", observedAt: now, contentDigest: hash,
      cluster: { id: hash, fingerprint: hash, headlineTokens: "distant title" },
    })).rejects.toThrow("require a file batch");
    await expect(env.writer.commitPoll(fence!, { sourceId: uploadedLinkSource.id, expectedWatermark: 0,
      nextDueAt: now + pollIntervalMs, result: { kind: "not-modified" } })).rejects.toThrow("require a file batch");
  } finally { env.close(); }
});

it("leaves files queued until the operator enables the uploaded-link source", async () => {
  const env = await setup();
  try {
    const file = env.writeBatch(JSON.stringify([uploadedUrl]));
    expect(await env.ingestion.tick()).toMatchObject({ polled: 1, uploads: { disabled: true, imported: 0 } });
    expect(readdirSync(join(env.inbox, "incoming"))).toEqual([file]);
    expect(env.requests).not.toContain(uploadedUrl);
  } finally { env.close(); }
});

it("retries a committed batch without duplicating articles when the archive write fails", async () => {
  const env = await setup();
  try {
    await env.enable();
    const file = env.writeBatch(JSON.stringify([uploadedUrl]));
    const processed = join(env.inbox, "processed");
    writeFileSync(processed, "fixture blocking the archive directory");
    expect(await env.ingestion.tick()).toMatchObject({
      polled: 1, extracted: 1, uploads: { imported: 1, processed: 0, errors: 1 },
    });
    expect(readdirSync(join(env.inbox, "incoming"))).toEqual([file]);
    unlinkSync(processed);
    env.next();
    expect(await env.ingestion.tick()).toMatchObject({ uploads: { imported: 0, duplicates: 1, processed: 1, errors: 0 } });
    expect(readdirSync(processed)).toEqual([file]);
    expect(env.requests.filter(url => url === uploadedUrl)).toHaveLength(1);
  } finally { env.close(); }
});
