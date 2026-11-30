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
  expect(story).toMatchObject({ title: "How Jeremiah Stepp used CPR", kind: "article", byline });
  expect(story.body).toHaveLength(2);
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
