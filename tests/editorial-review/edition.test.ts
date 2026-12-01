import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { computeEditionEvidenceDigest } from "../../lib/db/publication";
import { digest } from "../../lib/db/store";
import { withReviewEdition } from "../../worker/editorial-review/edition";
import { parseStory } from "../../worker/editorial-review/story";

it("rates the verified edition separately and leaves held, changed and unrelated stories alone", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dobrovinky-review-edition-"));
  const path = join(dir, "result.json");
  const source = parseStory({ id: "one", title: "At the orchard", intro: "The harvest is in.",
    url: "https://example.org/orchard", publisher: "Local News", byline: "Author",
    language: "en", tags: ["nature"], body: ["First paragraph.", "An old caption.", "Second paragraph."] });
  const unrelated = parseStory({ ...source, id: "two", url: "https://example.org/other" });
  const stories = [source, unrelated];
  const original = { language: "en", headline: source.title, perex: source.intro!, paragraphs: [source.body[0], source.body[2]], captions: [source.body[1]] };
  const captureSha256 = "a".repeat(64);
  const czech = { id: "cs-1", language: "cs", headline: "V sadu", perex: "Sklizeň je za námi.",
    paragraphs: ["Ovoce dozrálo."], captions: ["Starý sad."], fullReviewId: "review", extractionId: "extraction",
    extractionDigest: digest([captureSha256, original]), model: "fixture", modelVersion: "edition",
    scope: "shortened" as const, deterministicFidelity: "pass", semanticFidelity: "pass", fidelityUsageId: "check" };
  const result = { schemaVersion: 2, status: "pass", full: { review: { id: "review", decision: "pass" } }, sourceUrl: source.url,
    original, captureSha256, receipts: [{ purpose: "fidelity", usageId: "check" }], czech: { ...czech, fidelityDigest: computeEditionEvidenceDigest(czech) } };
  try {
    expect(await withReviewEdition(stories, path)).toBe(stories);
    await writeFile(path, "{");
    expect(await withReviewEdition(stories, path)).toBe(stories);
    await writeFile(path, JSON.stringify(result));
    const [edition, other] = await withReviewEdition(stories, path);
    expect(other).toBe(unrelated);
    expect(edition).toMatchObject({ id: source.id, url: source.url, language: "cs", intro: czech.perex, body: czech.paragraphs });
    expect(edition.contentHash).not.toBe(source.contentHash);
    const changed = parseStory({ ...source, body: [source.body[2], source.body[0]] });
    expect((await withReviewEdition([changed], path))[0]).toBe(changed);
    for (const invalid of [{ ...result, status: "hold" }, { ...result, receipts: [] },
      { ...result, czech: { ...result.czech, paragraphs: ["Změněná zpráva."] } }]) {
      await writeFile(path, JSON.stringify(invalid));
      expect(await withReviewEdition(stories, path)).toBe(stories);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
