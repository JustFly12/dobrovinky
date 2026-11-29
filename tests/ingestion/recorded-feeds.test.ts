import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeItems } from "../../lib/ingestion/discovery";
import { parseFeed } from "../../lib/ingestion/feed";
import { pilots } from "../../lib/ingestion/sources";

const expected = [
  ["sciencemag-cz", "Astronomie"],
  ["mit-news", "Research"],
  ["upworthy", "Culture"],
  ["reasons-to-be-cheerful", "Cities + Towns"],
  ["the-optimist-daily", "Arts & Culture"],
] as const;
const noon = Date.UTC(2026, 10, 29, 12);

it.each(expected)("parses and normalizes the reduced %s feed recording", (id, category) => {
  const pilot = pilots.find(candidate => candidate.source.id === id)!;
  const { source } = pilot;
  const xml = readFileSync(new URL(`./fixtures/${id}.xml`, import.meta.url));
  const items = parseFeed(xml);
  const expectedImages = id === "mit-news" ? ["https://news.mit.edu/sites/default/files/fixture.jpg"] : [];
  expect(items).toMatchObject([{
    title: "Fixture Garden Telescope",
    description: "Fixture summary.",
    categories: [category],
    publishedAt: noon,
    imageUrls: expectedImages,
  }]);
  expect(normalizeItems(items, pilot, {
    ...source, kind: "news", enabled: true, termsUrl: source.termsUrl ?? null, rank: source.rank ?? 0,
    periodMs: 900_000, hostPaths: source.hostPaths ?? [], categories: source.categories ?? [],
    minimumDelayMs: 3000, robotsException: null,
    poll: { watermark: 0, nextDueAt: 0, failures: 0, etag: null, lastModified: null },
  }, new URL(source.url), noon, [])).toMatchObject([{
    publisherId: id, discoveryUrl: source.url, headline: items[0].title, prefilter: { decision: "pass" },
  }]);
});
