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

test("validates optional intros without changing the existing snapshot when omitted", () => {
  const original = story("first");
  expect(parseStory(original)).toEqual(original);
  expect(original).not.toHaveProperty("intro");
  const annotated = parseStory({ ...original, intro: "  Publisher's introduction.\n" });
  expect(annotated.intro).toBe("Publisher's introduction.");
  expect(annotated.contentHash).not.toBe(original.contentHash);
  expect(parseStory(annotated)).toEqual(annotated);
  for (const intro of [null, 7, "", "   ", "a\0b", "x".repeat(3001)]) {
    expect(() => parseStory({ ...original, intro })).toThrow(/Invalid intro/u);
  }
});

test("validates attribution and sorts body links by position in normalized paragraphs", () => {
  const original = parseStory({ ...story("first"), intro: "Publisher intro." });
  expect(original.contentHash).toBe("465672d89075ffdc4bc6ef39bca3b60c4bd89f5164bc234a20b5e70c29bcaabf");
  const input = { ...original, body: [" 😀ABC ", "D"] };
  const url = "https://example.org/link";
  const first = { paragraph: 0, start: 0, end: 2, url };
  const second = { paragraph: 0, start: 2, end: 3, url };
  const third = { paragraph: 1, start: 0, end: 1, url };
  const attributed = parseStory({
    ...input, byline: " Author ", topCredit: { label: " Credit ", url },
    bodyLinks: [third, second, first],
  });
  expect(attributed).toMatchObject({
    byline: "Author", topCredit: { label: "Credit", url }, bodyLinks: [first, second, third],
  });
  expect(attributed.contentHash).not.toBe(parseStory(input).contentHash);
  expect(parseStory(attributed)).toEqual(attributed);
  for (const bodyLinks of [
    null, [null], [first, first], [{ ...first, paragraph: 2 }], [{ ...first, paragraph: -1 }],
    [{ ...first, end: 6 }], [{ ...first, start: 1 }], [{ ...first, end: 1 }],
    [{ ...first, end: 0 }], [{ ...first, start: 0.1 }], [{ ...first, url: "javascript:alert(1)" }],
  ]) {
    expect(() => parseStory({ ...input, bodyLinks })).toThrow(/bodyLinks/u);
  }
  for (const fields of [
    { byline: null }, { byline: "" }, { topCredit: { label: "Credit" } },
    { topCredit: { label: "Credit", url: "https://owner:password@example.org/" } },
    { endCredit: { label: " ", url } }, { endCredit: { label: "Credit", url: "//example.org" } },
  ]) {
    expect(() => parseStory({ ...input, ...fields })).toThrow(/byline|topCredit|endCredit/u);
  }
});

const gristUrl = "https://grist.org/energy/the-world-doesnt-need-solar-or-wind-it-needs-solar-and-wind/";
const hostedStoryInput = {
  ...story("grist"), intro: "Publisher intro.", byline: "Reporter", body: [], url: gristUrl,
  hostedArticle: { url: `${gristUrl}#content`, textSha256: "a".repeat(64) },
};

test("requires fixed inline text for current review entries", () => {
  expect(() => parseStory(hostedStoryInput)).toThrow(/hostedArticle/u);
  expect(() => parseStory({ ...hostedStoryInput, body: ["Article text."] })).toThrow(/hostedArticle/u);
  expect(() => parseStory({ ...hostedStoryInput, hostedArticle: undefined })).toThrow(/body/u);
});

test("retains hosted ratings as read-only history and accepts a separate fixed-text rating", async () => {
  const historical = { ...hostedStoryInput, contentHash: "b".repeat(64) };
  openRatings(dbPath).close();
  const db = new DatabaseSync(dbPath);
  try {
    db.prepare(`INSERT INTO rating_revisions (story_id, content_hash, score, reason, snapshot)
      VALUES (?, ?, ?, ?, ?)`).run(
      historical.id, historical.contentHash, 2, "Old hosted rating", JSON.stringify(historical),
    );
  } finally {
    db.close();
  }

  const fixed = parseStory({ ...hostedStoryInput, hostedArticle: undefined, body: ["Fixed publisher text."] });
  await writeFile(corpusPath, JSON.stringify([fixed]));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  const feed = await (await fetch(server.origin)).text();
  expect(feed).toMatch(/0 of 1 reviewed/u);
  expect(feed).toContain("Fixed publisher text.");
  expect(feed).not.toContain("Old hosted rating");
  const historyResponse = await fetch(`${server.origin}/rated?revision=1`);
  expect(historyResponse.headers.get("content-security-policy")).not.toContain("frame-src");
  const history = await historyResponse.text();
  expect(history).toContain("This rating refers to a live publisher page that may have changed since review.");
  expect(history).toContain(`href="${gristUrl}" rel="noreferrer" target="_blank">Read original`);
  expect(history).toContain("Old hosted rating");
  expect(history).not.toMatch(/<iframe|data-rating-form|>Current rating<\/a>/u);

  const getProfile = async () => (await fetch(`${server!.origin}/profile.json`)).json();
  const historicalRevision = { score: 2, reason: "Old hosted rating", story: historical };
  expect(await getProfile()).toMatchObject({ labelCount: 0, revisions: [historicalRevision] });

  const csrf = feed.match(/name="csrf" value="([^"]+)"/u)?.[1];
  expect(csrf).toBeTruthy();
  const submit = (from: string, hash: string, previous: string) => fetch(`${server!.origin}/rate?from=${from}`, {
    method: "POST", headers: { Origin: server!.origin },
    body: new URLSearchParams({ csrf: csrf!, id: fixed.id, hash, previous, score: "5", reason: "" }),
    redirect: "manual",
  });
  const blocked = await submit("rated", historical.contentHash, "1");
  expect(blocked.status).toBe(409);
  expect(await blocked.text()).toContain("This historical rating is read-only.");
  expect((await submit("review", fixed.contentHash, "")).status).toBe(303);
  expect(await getProfile()).toMatchObject({
    labels: [{ score: 5, story: fixed }],
    revisions: [historicalRevision, { score: 5, supersedes: null, story: fixed }],
  });
});

test("shows the full article inline and keeps its rating independent of the replaced brief", async () => {
  const brief = parseStory({ ...story("first"), kind: "brief" });
  const full = parseStory({
    ...brief, kind: "article", title: "Original headline", intro: "Original <em>introduction</em>.",
    body: ["Full article, first paragraph.", "Full article, last paragraph."],
    byline: "A. <Writer>",
    topCredit: { label: "From <Partner>", url: "https://example.org/top" },
    endCredit: { label: "Read & share", url: "https://example.org/end" },
    bodyLinks: [{ paragraph: 0, start: 14, end: 19, url: "https://example.org/link?a=1&b=2" }],
  });
  const legacy = openRatings(dbPath);
  try {
    expect(legacy.save({ story: brief, score: 2, reason: "Brief only", previous: null })?.revision).toBe(1);
  } finally {
    legacy.close();
  }

  await writeFile(corpusPath, JSON.stringify([full, story("second")]));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  const page = await (await fetch(server.origin)).text();
  expect(page).toMatch(/0 of 2 reviewed/u);
  expect(page).toMatch(/Original headline<\/h2>\s*<p class="article-intro" lang="en">Original &lt;em&gt;introduction&lt;\/em&gt;\.<\/p>\s*<div class="byline">/u);
  expect(page).toMatch(/<div class="byline"><a href="https:\/\/example\.org\/first"[^>]*>Example publisher<\/a>/u);
  expect(page).toContain("A. &lt;Writer&gt;");
  expect(page).toMatch(/<p class="article-credit top-credit"><a [^>]*>From &lt;Partner&gt;<\/a><\/p>[\s\S]*class="article-body"/u);
  expect(page).toMatch(/Full article, <a href="https:\/\/example\.org\/link\?a=1&amp;b=2"[^>]*>first<\/a> paragraph\.<\/p><p>Full article, last paragraph\.<\/p>/u);
  expect(page).toMatch(/<p class="article-credit end-credit"><a [^>]*>Read &amp; share<\/a><\/p>\s*<\/div>\s*<section [^>]*class="rating-panel"/u);
  expect(page).not.toContain("Brief only");
  expect(page).not.toContain("Review brief");
  expect(page.match(/class="article-intro"/gu)).toHaveLength(1);
  const token = page.match(/name="csrf" value="([^"]+)"/u)?.[1];
  expect(token).toBeTruthy();

  const response = await fetch(`${server.origin}/rate`, {
    method: "POST",
    headers: { Origin: server.origin },
    body: new URLSearchParams({
      csrf: token!, id: full.id, hash: full.contentHash, previous: "", score: "5", reason: "Whole article",
    }),
    redirect: "manual",
  });
  expect(response.status).toBe(303);
  const profile = await (await fetch(`${server.origin}/profile.json`)).json();
  expect(profile).toMatchObject({
    labels: [{ score: 5, story: full }],
    revisions: [
      { score: 2, reason: "Brief only", story: brief },
      { score: 5, reason: "Whole article", supersedes: null, story: full },
    ],
  });
  const oldPage = await (await fetch(`${server.origin}/rated?revision=1`)).text();
  expect(oldPage).toContain("Review brief");
  expect(oldPage).not.toContain("article-intro");
  const history = await (await fetch(`${server.origin}/rated?revision=2`)).text();
  expect(history).toMatch(/Original headline<\/h1>\s*<p class="article-intro" lang="en">Original &lt;em&gt;introduction&lt;\/em&gt;\./u);
  expect(history).toContain("From &lt;Partner&gt;");
  expect(history).toContain("Read &amp; share");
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

test("keeps all 50 full stories on the review feed and its anchored deep links", async () => {
  const stories = Array.from({ length: 50 }, (_, index) => parseStory({
    ...story(`story-${index}`, [`Example tag ${index}`]),
    title: `Example title ${index}`,
    body: [`Opening paragraph ${index}.`, `Last paragraph ${index}.`],
  }));
  await writeFile(corpusPath, JSON.stringify(stories));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  for (const pathname of ["/", "/review", "/review?story=story-49"]) {
    const response = await fetch(server.origin + pathname);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html.match(/<textarea\b/gu)).toHaveLength(50);
    expect(html.match(/name="score"/gu)).toHaveLength(300);
    for (const item of stories) {
      expect(html).toContain(item.title);
      expect(html).toContain(item.body[1]);
      expect(html).toContain(item.tags[0]);
    }
  }
  const link = await fetch(`${server.origin}/review?story=story-49`, { redirect: "manual" });
  expect(link.headers.get("location")).toMatch(/^\/review#story-/u);
});

test("negotiates an in-place save without bypassing the plain form's validation or revision guard", async () => {
  const first = story("first");
  const second = story("second");
  await writeFile(corpusPath, JSON.stringify([first, second]));
  server = await startReview({ dbPath, corpusPath, port: 0 });
  const { origin } = server;
  const html = await (await fetch(origin)).text();
  const token = html.match(/name="csrf" value="([^"]+)"/u)?.[1];
  expect(token).toBeTruthy();
  const values = { csrf: token!, id: first.id, hash: first.contentHash, previous: "", score: "0", reason: "First reason" };
  const submit = (values: Record<string, string>, accept = "application/json", from = origin) => fetch(
    `${origin}/rate?from=review`, {
      method: "POST", headers: { Origin: from, Accept: accept }, body: new URLSearchParams(values), redirect: "manual",
    });
  const blocked = await submit(values, "application/json", "https://invalid.example");
  expect(blocked.status).toBe(403);
  expect(await blocked.json()).toHaveProperty("message");
  expect((await submit({ ...values, csrf: "invalid" })).status).toBe(403);

  const firstSave = await submit(values);
  expect(firstSave.status).toBe(200);
  expect(firstSave.headers.get("location")).toBeNull();
  expect(await firstSave.json()).toMatchObject({ rating: { revision: 1, score: 0 } });

  const conflict = await submit({ ...values, score: "5", reason: "Another tab" });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ rating: { revision: 1, score: 0 } });

  const fallback = await submit({ ...values, previous: "1", score: "5", reason: "" }, "text/html");
  expect(fallback.status).toBe(303);
  const location = fallback.headers.get("location");
  expect(location).toMatch(/^\/review\?saved=2#rating-/u);
  expect(await (await fetch(origin + location)).text()).toContain("Saved 5 · Amazing");

  const historical = await (await fetch(`${origin}/rated?revision=1`)).text();
  expect(historical).toContain("First reason");
  expect(historical).not.toContain('name="score"');
  expect(historical).toContain("/rated?revision=2#rating");

  const changed = parseStory({ ...first, body: ["An updated publisher story."] });
  await writeFile(corpusPath, JSON.stringify([changed, second]));
  const staleStory = await submit({ ...values, previous: "2", score: "1" });
  expect(staleStory.status).toBe(409);
  expect(await staleStory.json()).not.toHaveProperty("rating");
  expect(await (await fetch(`${origin}/profile.json`)).json()).toMatchObject({
    labelCount: 1, revisionCount: 2, histogram: [0, 0, 0, 0, 0, 1],
  });
});
