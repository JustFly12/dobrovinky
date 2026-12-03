import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, expect, it } from "vitest";
import { createSafeFetch, type Dispatch } from "../../lib/ingestion/fetch";
import { recordFeedDay } from "../../scripts/test/recorded-day";
import { firstSlot, foreign, native, publisherPage, reducedFeed, slotMs } from "./fixtures/t501-replay";

const scratch: string[] = [];
afterEach(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

const emptyFeed = '<rss version="2.0"><channel><title>Fixture</title></channel></rss>';
const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
function reply(status: number, mime: string, value: string | Buffer, headers: Record<string, string> = {}) {
  return { status, headers: { "content-type": mime, ...headers },
    body: (async function* () { yield Buffer.from(value); })() };
}

async function setup(publisherDispatch: Dispatch, oversleep = false, robotsStatus = 200) {
  const dir = await mkdtemp(join(tmpdir(), "dobrovinky-recorded-day-"));
  scratch.push(dir);
  let time = firstSlot;
  let sleptLate = false;
  const clock = {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
      if (oversleep && !sleptLate && ms > slotMs / 2) { time += slotMs + 1; sleptLate = true; }
    },
  };
  const fetch = createSafeFetch({ clock, backoffHttpFailures: true, resolve: async () => ["93.184.216.34"],
    dispatch: async request => request.url.pathname === "/robots.txt"
      ? reply(robotsStatus, "text/plain", "User-agent: *\nAllow: /\n") : publisherDispatch(request),
  });
  return { directory: join(dir, "capture"), startAt: firstSlot, slots: 2, clock, fetch, sources: [native.pilot],
    advance: (ms: number) => { time += ms; } };
}

it("links an unchanged feed to the saved body and retains its requested validator", async () => {
  const etag = '"origin-feed-v1"';
  const options = await setup(async ({ url, headers }) => {
    expect(url.href).toBe(native.pilot.source.url);
    return headers["if-none-match"] === etag ? reply(304, "application/rss+xml", "")
      : reply(200, "application/rss+xml", emptyFeed, { etag });
  });
  const manifest = await recordFeedDay(options);
  const [first, second] = manifest.slots.map(slot => slot.feeds[0]);
  expect(first).toMatchObject({ status: 200, bodySha256: digest(emptyFeed), validators: { etag } });
  expect(second).toMatchObject({ status: 304, priorBodySha256: first.bodySha256, requestedValidators: { etag } });
  expect(await readFile(join(options.directory, "bodies", digest(emptyFeed)), "utf8")).toBe(emptyFeed);
  expect(JSON.parse(await readFile(join(options.directory, "manifest.json"), "utf8"))).toMatchObject({ endsAt: firstSlot + 2 * slotMs });
});

it("records a 304 without a baseline as a failed feed observation", async () => {
  const options = await setup(async () => reply(304, "application/rss+xml", ""));
  const manifest = await recordFeedDay({ ...options, slots: 1 });
  expect(manifest.slots[0].feeds[0]).toMatchObject({ status: 304, reason: "http-304" });
  expect(manifest.slots[0].feeds[0].priorBodySha256).toBeUndefined();
});

it("marks elapsed slots missed and issues requests only for remaining slots", async () => {
  let requests = 0;
  const options = await setup(async () => {
    requests++;
    return reply(200, "application/rss+xml", emptyFeed);
  }, true);
  const manifest = await recordFeedDay({ ...options, slots: 3 });
  expect(manifest.slots.map(slot => slot.outcome)).toEqual(["observed", "missed", "observed"]);
  expect(manifest.slots[1].feeds).toEqual([]);
  expect(requests).toBe(2);
});

it("refuses an existing recording destination", async () => {
  const options = await setup(async () => reply(200, "application/rss+xml", emptyFeed));
  await recordFeedDay({ ...options, slots: 1 });
  await expect(recordFeedDay(options)).rejects.toMatchObject({ code: "EEXIST" });
  expect(JSON.parse(await readFile(join(options.directory, "manifest.json"), "utf8")).slots).toHaveLength(1);
});

it("preserves a partial archive and omits the final manifest if the size cap is exceeded", async () => {
  const options = await setup(async () => reply(200, "application/rss+xml", emptyFeed + " ".repeat(4096)));
  await expect(recordFeedDay({ ...options, archiveLimitBytes: 2048 })).rejects.toThrow(/archive limit/i);
  expect(JSON.parse(await readFile(join(options.directory, "session.json"), "utf8"))).toMatchObject({ requestedSlots: 2 });
  await expect(readFile(join(options.directory, "manifest.json"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("binds a captured article and exact credited lead to its observed candidate", async () => {
  const bytes = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#789" } }).png().toBuffer();
  const options = await setup(async ({ url }) => {
    if (url.href === native.pilot.source.url) return reply(200, "application/rss+xml", reducedFeed(native));
    if (url.href === native.url) return reply(200, "text/html", publisherPage(native));
    expect(url.href).toBe(native.image);
    return reply(200, "image/png", bytes);
  });
  const manifest = await recordFeedDay({ ...options, slots: 1 });
  expect(manifest.slots[0].cohort).toMatchObject([{ sourceId: native.pilot.source.id, candidateUrl: native.url, outcome: "captured",
    article: { bodySha256: digest(publisherPage(native)) }, image: { finalUrl: native.image, bodySha256: digest(bytes) },
    credit: "Jana Lesná" }]);
});

it("holds an incomplete extraction and a denied image, without retrying either article in the next slot", async () => {
  const requests: string[] = [];
  const options = await setup(async ({ url }) => {
    requests.push(url.href);
    if (url.href === native.pilot.source.url) return reply(200, "application/rss+xml", reducedFeed(native));
    if (url.href === foreign.pilot.source.url) return reply(200, "application/rss+xml", reducedFeed(foreign));
    if (url.href === native.url) return reply(200, "text/html", publisherPage(native, true));
    if (url.href === foreign.url) return reply(200, "text/html", publisherPage(foreign));
    expect(url.href).toBe(foreign.image);
    return reply(403, "text/plain", "Denied");
  });
  const manifest = await recordFeedDay({ ...options, sources: [native.pilot, foreign.pilot] });
  expect(manifest.slots[0].cohort).toMatchObject([
    { candidateUrl: native.url, outcome: "held", article: { status: 200 } },
    { candidateUrl: foreign.url, outcome: "held", image: { status: 403, reason: "http-403" } },
  ]);
  expect(manifest.slots[1].cohort).toEqual([]);
  expect(requests).not.toContain(native.image);
  expect(requests.filter(url => url === foreign.url)).toHaveLength(1);
});

it("does not start any more feed or cohort requests after the window ends inside a slot", async () => {
  let advance: (ms: number) => void = () => { throw new Error("Uninitialized clock"); };
  const requests: string[] = [];
  const options = await setup(async ({ url }) => {
    requests.push(url.href);
    advance(slotMs);
    return reply(200, "application/rss+xml", emptyFeed);
  });
  advance = options.advance;
  const manifest = await recordFeedDay({ ...options, slots: 1, sources: [native.pilot, foreign.pilot] });
  expect(requests).toEqual([native.pilot.source.url]);
  expect(manifest.slots[0].feeds).toMatchObject([{ reason: "window-ended" }, { reason: "window-ended" }]);
  expect(manifest.slots[0].feeds[0].bodySha256).toBeUndefined();
});

it("identifies a robots denial as preflight evidence with no upstream feed status", async () => {
  const options = await setup(async () => { throw new Error("Unexpected publisher request"); }, false, 403);
  const manifest = await recordFeedDay({ ...options, slots: 1 });
  expect(manifest.slots[0].feeds[0]).toMatchObject({ stage: "preflight", reason: "http-403" });
  expect(manifest.slots[0].feeds[0].status).toBeUndefined();
});

it("preserves a malformed body without reusing its validators", async () => {
  let calls = 0;
  const options = await setup(async ({ headers }) => {
    if (++calls === 1) return reply(200, "application/rss+xml", "<not-rss>", { etag: '"malformed"' });
    return headers["if-none-match"] ? reply(304, "application/rss+xml", "") : reply(200, "application/rss+xml", emptyFeed);
  });
  const manifest = await recordFeedDay(options);
  const [first, second] = manifest.slots.map(slot => slot.feeds[0]);
  expect(first).toMatchObject({ status: 200, reason: "feed-malformed", bodySha256: digest("<not-rss>") });
  expect(second).toMatchObject({ status: 200, bodySha256: digest(emptyFeed) });
  expect(second.requestedValidators).toBeUndefined();
});

it("does not fetch an image URL carrying a signed-access parameter", async () => {
  const signed = native.image + "?token=fixture";
  const options = await setup(async ({ url }) => {
    if (url.href === native.pilot.source.url) return reply(200, "application/rss+xml", reducedFeed(native));
    expect(url.href).toBe(native.url);
    return reply(200, "text/html", publisherPage({ ...native, image: signed }));
  });
  const manifest = await recordFeedDay({ ...options, slots: 1 });
  expect(manifest.slots[0].cohort).toMatchObject([{ outcome: "held", reason: "image-provenance" }]);
  expect(manifest.slots[0].cohort[0].image).toBeUndefined();
});

it("holds an image with an incomplete raster even when its dimensions are readable", async () => {
  const complete = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#789" } }).png().toBuffer();
  const truncated = complete.subarray(0, complete.length - 12);
  const options = await setup(async ({ url }) => {
    if (url.href === native.pilot.source.url) return reply(200, "application/rss+xml", reducedFeed(native));
    if (url.href === native.url) return reply(200, "text/html", publisherPage(native));
    expect(url.href).toBe(native.image);
    return reply(200, "image/png", truncated);
  });
  const manifest = await recordFeedDay({ ...options, slots: 1 });
  expect(manifest.slots[0].cohort).toMatchObject([{ outcome: "held", reason: "image-decode", image: { bodySha256: digest(truncated) } }]);
});
