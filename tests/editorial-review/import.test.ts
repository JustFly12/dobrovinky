import { execFileSync } from "node:child_process";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { extractOwnerArticle, importTargets } from "../../scripts/editorial/import-article";
import { applyImportedStories, saveImportedStory } from "../../scripts/editorial/import-store";
import { openRatings } from "../../worker/editorial-review/ratings";
import { startReview } from "../../worker/editorial-review/server";
import { parseStory } from "../../worker/editorial-review/story";

const guardian = importTargets.guardian;
const redCross = importTargets["red-cross"];
const title = "Theaster Gates and the future of Pickard China";
const intro = "At a small factory, twelve workers keep a craft alive.";
const first = "Theaster Gates met the Pickard China workers early one morning and spent the rest of the day listening to how they made each type of porcelain by hand.";
const last = "The visit ended in the workshop. The team would meet again the following week to discuss what to do with the old kiln and the equipment kept beside it.";
const section = "The old workshop";
const byline = "By An Example Writer";
const creditLabel = "Source: Example Writer";
const html = `<!doctype html><html><head><link rel="canonical" href="${guardian.brief.url}"></head><body>
  <nav><h1>News menu</h1><p>Unrelated navigation.</p></nav><article>
  <header><h1>${title}</h1><div data-gu-name="standfirst"><p>${intro}</p></div><p class="byline">${byline}</p></header>
  <div itemprop="articleBody"><p>${title}</p><p>${intro}</p><p>${first}</p>
  <h2>${section}</h2><aside><p>Subscribe for more.</p></aside><p>${last}</p>
  <p class="article-credit">Source: <a href="/contributors/example-writer">Example Writer</a></p></div></article>
  <footer><p>Unrelated footer.</p></footer></body></html>`;
const redCrossText = `How Jeremiah Stepp used CPR

By An Example Writer

Jeremiah Stepp had just learned CPR in his health class when his father collapsed at home. The exercise had seemed straightforward at the time, and the memory helped him decide what to do.

The family waited with their neighbors for the team to return. Later they thanked the responders and asked the school to organize a training session for other students.`;
let directory: string;
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "dobrovinky-import-")); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

test("extracts exact ordered article text and scoped attribution from owner HTML", () => {
  const story = extractOwnerArticle(html, guardian);
  expect(story).toMatchObject({
    ...guardian.brief, kind: "article", title, intro, byline, body: [first, section, last],
    endCredit: { label: creditLabel, url: "https://www.theguardian.com/contributors/example-writer" },
  });
});

test("accepts plain article text with a headline and byline", () => {
  const story = extractOwnerArticle(redCrossText, redCross);
  expect(story).toMatchObject({
    title: "How Jeremiah Stepp used CPR", kind: "article", byline, intro: redCross.editorialIntro,
    body: redCrossText.split("\n\n").slice(2),
  });
});

test("adds an editorial intro when HTML supplies no standfirst and keeps the original paragraphs", () => {
  const withoutStandfirst = html.replace(`<div data-gu-name="standfirst"><p>${intro}</p></div>`, "");
  const story = extractOwnerArticle(withoutStandfirst, guardian);
  expect(story).toMatchObject({ title, intro: guardian.editorialIntro, body: [intro, first, section, last] });
});

test("recognizes a punctuated text headline and a separate source lead above a byline", () => {
  const punctuatedTitle = title + "?";
  const story = extractOwnerArticle([punctuatedTitle, intro, byline, first, last].join("\n\n"), guardian);
  expect(story).toMatchObject({ title: punctuatedTitle, intro, byline, body: [first, last] });
});

test("keeps adjacent copied paragraphs separate and excludes publication metadata", () => {
  const copied = [guardian.publisherHeadline, intro, "Erin Feher", "Mon 23 Nov 2026 12.00 GMT", "", first, last].join("\n");
  expect(extractOwnerArticle(copied, guardian)).toMatchObject({
    title: guardian.publisherHeadline, intro, byline: "Erin Feher", body: [first, last],
  });
  const mixed = redCrossText.replace(byline + "\n\n", byline + "\nNovember 24, 2026\n\n")
    .replace("what to do.\n\n", "what to do.\n");
  expect(extractOwnerArticle(mixed, redCross).body).toEqual(redCrossText.split("\n\n").slice(2));
});

test("finds the verified headline after a section label and removes both header times", () => {
  const wrappedHeadline = guardian.publisherHeadline.replace(" on taking", "\non taking").replaceAll("’", "'");
  const copied = [
    "Art and design", wrappedHeadline, "Erin Feher", "Mon 23 Nov 2026 12.00 GMT", "Last modified on Tue 24 Nov 2026 13.00 GMT",
    "", first, last,
  ].join("\n");
  expect(extractOwnerArticle(copied, guardian)).toMatchObject({
    title: wrappedHeadline.replace("\n", " "), intro: guardian.editorialIntro, byline: "Erin Feher", body: [first, last],
  });
});

test("joins obvious hard wraps within blank-separated plain text paragraphs", () => {
  const hardWrapped = [
    guardian.publisherHeadline,
    first.replace("morning and", "morning\nand"),
    last.replace("week to", "week\nto"),
  ].join("\n\n");
  expect(extractOwnerArticle(hardWrapped, guardian).body).toEqual([first, last]);
});

test("excludes the Guardian topic and reuse footer from a full text selection", () => {
  const copied = [guardian.publisherHeadline, first, last, "Explore more on these topics", "Art and design", "Reuse this content"].join("\n");
  expect(extractOwnerArticle(copied, guardian).body).toEqual([first, last]);
});

test("uses a canonical-confirmed article body alongside unrelated semantic cards", () => {
  const withRelated = html.replace("<footer>", "<article><h2>Other reporting</h2><p>Unrelated story preview.</p></article><footer>");
  expect(extractOwnerArticle(withRelated, guardian)).toMatchObject({ title, body: [first, section, last] });
  expect(() => extractOwnerArticle(withRelated.replace(/<link[^>]+>/u, ""), guardian)).toThrow(/multiple/u);
  expect(() => extractOwnerArticle(withRelated.replace("<p>Unrelated story preview", '<p itemprop="articleBody">Unrelated story preview'), guardian)).toThrow(/multiple/u);
});

test("uses each publisher's verified headline for body-only text and retains the opening question", () => {
  const openingQuestion = "What would happen to the old factory?";
  const guard = extractOwnerArticle([openingQuestion, first, last].join("\n\n"), guardian);
  const crossBody = redCrossText.split("\n\n").slice(2);
  const cross = extractOwnerArticle(crossBody.join("\n\n"), redCross);
  expect(guard).toMatchObject({
    title: guardian.publisherHeadline, intro: guardian.editorialIntro, body: [openingQuestion, first, last],
  });
  expect(cross).toMatchObject({
    title: redCross.publisherHeadline, intro: redCross.editorialIntro, body: crossBody,
  });
});

test("rejects links, mismatched canonicals, unstructured full pages and visibly partial material", () => {
  expect(() => extractOwnerArticle("", guardian)).toThrow();
  expect(() => extractOwnerArticle(guardian.brief.url, guardian)).toThrow();
  expect(() => extractOwnerArticle(html.replace(guardian.brief.url, redCross.brief.url), guardian)).toThrow(/source/i);
  expect(() => extractOwnerArticle(`<html><body><main><h1>${title}</h1><p>${first}</p><p>${last}</p></main></body></html>`, guardian)).toThrow();
  expect(() => extractOwnerArticle(html.replace(last, "Continue reading with a subscription…"), guardian)).toThrow();
  expect(() => extractOwnerArticle(html.replace(last, "The team brought in all of their"), guardian)).toThrow();
  expect(() => extractOwnerArticle(html.slice(0, html.indexOf("</article>")), guardian)).toThrow();
});

test("publishes independent private records atomically and treats an identical retry as success", async () => {
  const imports = join(directory, "imports");
  const guard = extractOwnerArticle(html, guardian);
  const cross = extractOwnerArticle(redCrossText, redCross);
  const results = await Promise.all([
    saveImportedStory(imports, guardian, guard), saveImportedStory(imports, redCross, cross),
    saveImportedStory(imports, guardian, guard),
  ]);
  expect(results.sort()).toEqual(["saved", "saved", "unchanged"]);
  expect((await stat(join(imports, guardian.brief.id + ".json"))).mode & 0o777).toBe(0o600);
  expect((await stat(imports)).mode & 0o777).toBe(0o700);
  const revised = extractOwnerArticle(html.replace(last, first + " " + last), guardian);
  await expect(saveImportedStory(imports, guardian, revised)).rejects.toThrow(/already imported/i);
  expect(applyImportedStories([guardian.brief, redCross.brief], imports)).toEqual([guard, cross]);
});

test("corrects an import against the previewed version without losing another correction", async () => {
  const original = extractOwnerArticle(html, guardian);
  const corrected = [first, last].map(block => extractOwnerArticle(html.replace(last, block + " " + last), guardian));
  await saveImportedStory(directory, guardian, original);
  const competing = await Promise.allSettled(corrected.map(story =>
    saveImportedStory(directory, guardian, story, original.contentHash)));
  expect(competing.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  const [winner] = applyImportedStories([parseStory(guardian.brief)], directory);
  const accepted = corrected.find(story => story.contentHash === winner.contentHash)!;
  await expect(saveImportedStory(directory, guardian, accepted, original.contentHash)).resolves.toBe("unchanged");
});

test("the saved-file command previews, imports and retries within its local workspace", async () => {
  const filename = join(directory, "my article's HTML.html");
  await writeFile(filename, html);
  const projectFile = (name: string) => fileURLToPath(new URL("../../" + name, import.meta.url));
  const command = (...options: string[]) => execFileSync(process.execPath, [
    "--disable-warning=ExperimentalWarning", "--import", projectFile("node_modules/tsx/dist/loader.mjs"),
    projectFile("scripts/editorial/import.ts"), "guardian", "--file", filename, ...options,
  ], { cwd: directory, encoding: "utf8" });
  const imports = join(directory, ".local/editorial/imports");
  expect(command("--preview")).toContain(title);
  await expect(stat(imports)).rejects.toMatchObject({ code: "ENOENT" });
  expect(command()).toContain("Imported The Guardian");
  expect(command()).toContain("Already imported The Guardian");
  expect(command("--preview")).toContain(" --replace " + extractOwnerArticle(html, guardian).contentHash);
});

test("refreshes the served review from the same overlay while retaining the original brief rating", async () => {
  const corpusPath = join(directory, "stories.json");
  const dbPath = join(directory, "ratings.sqlite");
  const imports = join(directory, "imports");
  const brief = parseStory(guardian.brief);
  const untouched = parseStory(redCross.brief);
  await writeFile(corpusPath, JSON.stringify([brief, untouched]));
  const db = openRatings(dbPath);
  const saved = db.save({ story: brief, score: 4, reason: "Original version", previous: null });
  db.close();
  const server = await startReview({ dbPath, corpusPath, imports, port: 0 });
  try {
    const before = await (await fetch(server.origin + "/review")).text();
    expect(before).toContain(brief.title);
    const original = extractOwnerArticle(html, guardian);
    expect(original.contentHash).not.toBe(brief.contentHash);
    await saveImportedStory(imports, guardian, original);
    const after = await (await fetch(server.origin + "/review")).text();
    expect(after).toContain(original.title);
    expect(after).toContain(last);
    expect(after).toContain(untouched.title);
    expect(after).not.toContain(brief.title);
    const ratings = openRatings(dbPath);
    try {
      expect(ratings.latest(brief.id, brief.contentHash)).toMatchObject({ revision: saved?.revision, score: 4, story: brief });
      expect(ratings.latest(original.id, original.contentHash)).toBeUndefined();
    } finally { ratings.close(); }
  } finally { await server.close(); }
});
