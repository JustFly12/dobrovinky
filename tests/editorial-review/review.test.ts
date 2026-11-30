import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openRatings } from "../../worker/editorial-review/ratings";
import { buildProfile, scoreStory } from "../../worker/editorial-review/profile";
import { startReview } from "../../worker/editorial-review/server";
import { parseStory } from "../../worker/editorial-review/story";

const story = (id: string, tags = ["origami"]) => parseStory({
  id, title: "An origami garden", body: ["First paragraph.", "Second paragraph."],
  url: `https://example.org/${id}`, publisher: "Example publisher", language: "en", tags,
});

let directory: string;
let dbPath: string;
let corpusPath: string;
let server: Awaited<ReturnType<typeof startReview>> | undefined;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "dobrovinky-editorial-"));
  dbPath = join(directory, "ratings.sqlite");
  corpusPath = join(directory, "stories.json");
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(directory, { recursive: true, force: true });
});

test("retains owner edits and the exact rated source snapshot after a database reopen", () => {
  const example = story("first");
  const initial = openRatings(dbPath);
  const first = initial.save({ story: example, score: 0, reason: "Too stressful", previous: null });
  expect(initial.save({ story: example, score: 4, reason: "", previous: null })).toBeNull();
  initial.close();

  const reopened = openRatings(dbPath);
  try {
    const current = reopened.save({ story: example, score: 5, reason: "", previous: first!.revision });
    expect(current?.supersedes).toBe(first?.revision);
    expect(reopened.revisions()).toMatchObject([
      { score: 0, reason: "Too stressful", actor: "owner", story: example },
      { score: 5, reason: "", actor: "owner", story: example },
    ]);
    const changed = parseStory({ ...example, body: ["The publisher revised the article."] });
    expect(reopened.latest(changed.id, changed.contentHash)).toBeUndefined();
    expect(reopened.latest(example.id, example.contentHash)?.score).toBe(5);
  } finally {
    reopened.close();
  }
});

test("leaves an unrelated SQLite database and its journal mode untouched", () => {
  const unrelated = new DatabaseSync(dbPath);
  try {
    unrelated.exec("CREATE TABLE article (identifier TEXT)");
    expect(() => openRatings(dbPath)).toThrow(/dedicated ratings database/u);
    expect(unrelated.prepare("PRAGMA journal_mode").get()?.journal_mode).toBe("delete");
    expect(unrelated.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all())
      .toMatchObject([{ name: "article" }]);
  } finally {
    unrelated.close();
  }
});

test("uses independent observed labels, updates after an edit and abstains on weak overlap", () => {
  const db = openRatings(dbPath);
  try {
    expect(scoreStory(buildProfile(db.revisions()), story("new"))).toMatchObject({
      status: "no_ratings", estimate: null, evidence: [],
    });
    const evidence = ["a", "b", "c"].map((id) =>
      db.save({ story: story(id), score: 1, reason: "Observed opinion", previous: null })!);
    const profile = buildProfile(db.revisions());
    expect(scoreStory(profile, story("a"))).toMatchObject({ status: "sparse_evidence", estimate: null });
    const unrelated = parseStory({ ...story("other", ["sculpture"]), title: "Stone carving exhibition" });
    expect(scoreStory(profile, unrelated)).toMatchObject({ status: "no_overlap", estimate: null });
    expect(scoreStory(profile, story("new"))).toMatchObject({
      status: "estimated", estimate: 1,
      evidence: [
        { storyId: "c", score: 1, sharedTags: ["origami"] },
        { storyId: "b", score: 1 },
        { storyId: "a", score: 1 },
      ],
    });

    db.save({ story: story("a"), score: 4, reason: "On reflection", previous: evidence[0].revision });
    const updated = buildProfile(db.revisions());
    expect(updated).toMatchObject({ revisionCount: 4, labelCount: 3, histogram: [0, 2, 0, 0, 1, 0] });
    expect(scoreStory(updated, story("new"))).toMatchObject({
      estimate: 2, evidence: [{ storyId: "a", score: 4, reason: "On reflection" }, {}, {}],
    });
  } finally {
    db.close();
  }
});

test("rejects invalid source URLs and renders source text and reasons as plain text", async () => {
  expect(() => parseStory({ ...story("first"), url: "javascript:alert(1)" })).toThrow(/URL/u);
  const item = { ...story("first"), title: "<img src=x>", body: ["<script>unsafe()</script>"] };
  await writeFile(corpusPath, JSON.stringify([item]));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  const page = await fetch(server.origin);
  expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  const html = await page.text();
  expect(html).toContain("&lt;img src=x&gt;");
  expect(html).toContain("&lt;script&gt;unsafe()&lt;/script&gt;");
  expect(html).not.toContain("<script>unsafe()</script>");
});

test("blocks other hosts, origins, CSRF tokens, stale submissions and non-form mutations", async () => {
  const first = story("first");
  await writeFile(corpusPath, JSON.stringify([first]));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  const { origin } = server;
  const hostileHost = await new Promise<number | undefined>((resolve, reject) => {
    const request = httpRequest(origin, { headers: { Host: "invalid.example" } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on("error", reject);
    request.end();
  });
  expect(hostileHost).toBe(403);
  const html = await (await fetch(origin)).text();
  const token = html.match(/name="csrf" value="([^"]+)"/u)?.[1];
  expect(token).toBeTruthy();
  const values = { csrf: token!, id: first.id, hash: first.contentHash, previous: "", score: "0", reason: "" };
  const write = (patch = {}, from: string | null = origin) => fetch(`${origin}/rate`, {
    method: "POST",
    headers: from ? { Origin: from } : {},
    body: new URLSearchParams({ ...values, ...patch }),
    redirect: "manual",
  });
  expect((await fetch(`${origin}/rate`)).status).toBe(405);
  expect((await write({}, "https://invalid.example")).status).toBe(403);
  expect((await write({}, null)).status).toBe(403);
  expect((await write({ csrf: "invalid" })).status).toBe(403);
  expect((await write({ score: "6" })).status).toBe(400);
  expect((await write({ reason: "x".repeat(2000) })).status).toBe(400);
  expect((await fetch(`${origin}/rate`, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{}",
  })).status).toBe(415);
  expect(await (await fetch(`${origin}/profile.json`)).json()).toMatchObject({ labelCount: 0 });
  expect((await write()).status).toBe(303);
  expect((await write({ score: "5" })).status).toBe(409);
  expect(await (await fetch(`${origin}/profile.json`)).json()).toMatchObject({
    labelCount: 1, revisionCount: 1, histogram: [1, 0, 0, 0, 0, 0],
  });
});

test("summarizes recurring high and low owner-rated tags with live evidence and notes", () => {
  const db = openRatings(dbPath);
  try {
    db.save({ story: story("origami-1"), score: 5, reason: "Unexpected craft", previous: null });
    db.save({ story: story("origami-2"), score: 4, reason: "", previous: null });
    const later = db.save({ story: story("crisis-1", ["crisis"]), score: 0, reason: "Distressing", previous: null })!;
    db.save({ story: story("crisis-2", ["crisis"]), score: 1, reason: "", previous: null });
    expect(buildProfile(db.revisions()).tagSignals).toMatchObject([
      { tag: "crisis", direction: "low", support: 2, total: 2, evidence: [{ storyId: "crisis-2" }, { reason: "Distressing" }] },
      { tag: "origami", direction: "high", support: 2, total: 2, evidence: [{ storyId: "origami-2" }, { reason: "Unexpected craft" }] },
    ]);
    db.save({ story: later.story, score: 4, reason: "Worth a second look", previous: later.revision });
    expect(buildProfile(db.revisions()).tagSignals.map(signal => signal.tag)).toEqual(["origami"]);
  } finally {
    db.close();
  }
});

test("separates editorial briefs from full articles in rendering and rating provenance", async () => {
  const full = story("first");
  const brief = parseStory({ ...full, kind: "brief" });
  expect(brief.contentHash).not.toBe(full.contentHash);
  await writeFile(corpusPath, JSON.stringify([brief]));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  const html = await (await fetch(server.origin)).text();
  expect(html).toContain("Review brief");
});

test("requires an explicit timezone and a real calendar date for discovery timestamps", () => {
  const original = story("first");
  const input = { ...original, discoveryUrl: "https://example.org/discovery", publishedAt: "2026-11-24" };
  const legacy = parseStory(input);
  expect(legacy.contentHash).toBe("feb8f6a10aa8016f7e4999b1e8341d4f95338f3d9b22e485254c25f4bf7e9c9f");
  expect(legacy).not.toHaveProperty("discoveredAt");

  const shared = "2026-11-28T14:20:15+01:00";
  const updated = parseStory({ ...input, discoveredAt: shared });
  expect(updated.discoveredAt).toBe(shared);
  expect(updated.contentHash).not.toBe(legacy.contentHash);
  for (const discoveredAt of ["2026-11-28", "2026-11-28T14:20:15", "2026-02-31T14:20:15Z", "2026-11-28T24:00:00Z"]) {
    expect(() => parseStory({ ...input, discoveredAt })).toThrow(/discoveredAt/u);
  }
});

test("shows publisher and discovery dates separately, then preserves both in a saved profile export", async () => {
  const input = {
    ...story("first"),
    discoveryUrl: "https://example.org/discovery",
    publishedAt: "2026-11-24",
    discoveredAt: "2026-11-28T13:20:15.000Z",
  };
  const published = /Published <time datetime="2026-11-24">24 Nov 2026<\/time>/u;
  const shared = /Shared <time datetime="2026-11-28T13:20:15\.000Z">28 Nov 2026<\/time>/u;
  await writeFile(corpusPath, JSON.stringify([input]));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  const page = await (await fetch(server.origin)).text();
  expect(page).toMatch(published);
  expect(page).toMatch(shared);

  const token = page.match(/name="csrf" value="([^"]+)"/u)?.[1];
  expect(token).toBeTruthy();
  const response = await fetch(`${server.origin}/rate`, {
    method: "POST",
    headers: { Origin: server.origin },
    body: new URLSearchParams({
      csrf: token!, id: input.id, hash: parseStory(input).contentHash, previous: "", score: "4", reason: "",
    }),
    redirect: "manual",
  });
  expect(response.status).toBe(303);
  await writeFile(corpusPath, "[]");
  const rated = await (await fetch(`${server.origin}/rated?revision=1`)).text();
  expect(rated).toMatch(published);
  expect(rated).toMatch(shared);
  const profile = await (await fetch(`${server.origin}/profile.json`)).json();
  expect(profile).toMatchObject({
    labels: [{ story: { discoveredAt: input.discoveredAt, publishedAt: input.publishedAt } }],
    revisions: [{ story: { discoveredAt: input.discoveredAt, publishedAt: input.publishedAt } }],
  });
  expect(scoreStory(profile, story("new")).evidence).toMatchObject([{
    discoveredAt: input.discoveredAt, publishedAt: input.publishedAt, discoveryUrl: input.discoveryUrl,
  }]);
});
