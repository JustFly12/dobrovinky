import { expect, it } from "vitest";
import type { DueSource } from "../../lib/ingestion/discovery";
import { normalizeItems } from "../../lib/ingestion/discovery";
import { pilots } from "../../lib/ingestion/sources";
import type { FeedItem } from "../../lib/ingestion/feed";

const mit = pilots.find(pilot => pilot.source.id === "mit-news")!;
const editorialTime = Date.parse("2026-11-29T12:00:00Z");
const feedUrl = new URL(mit.source.url);
const source: DueSource = {
  ...mit.source, kind: "news", enabled: true, hostPaths: mit.source.hostPaths!, categories: mit.source.categories!,
  rank: 3, termsUrl: mit.source.termsUrl ?? null, robotsException: null, minimumDelayMs: 3000, periodMs: 900_000,
  poll: { etag: null, lastModified: null, watermark: 0, nextDueAt: 0, failures: 0 },
};
const common: FeedItem = {
  title: "Volunteers revive historic river observatory with optical telescope",
  description: "People repaired the observatory chimney and calibrated its telescope using star charts to make recorded public observations possible.",
  categories: ["Research"], imageUrls: [], publishedAt: editorialTime,
  url: "https://news.mit.edu/2026/restoring-an-observatory-1129",
};

it("clusters corroborated same-story coverage and holds a similar headline with different evidence", () => {
  const recent = {
    id: "existing", canonicalUrl: "https://www.upworthy.com/observatory/", fingerprint: "fixture",
    headlineTokens: "historic observatory optical revive river telescope volunteers", observedAt: editorialTime,
    selectedItemId: null, winnerRevision: 0, language: "en", publishedAt: editorialTime, description: common.description!,
  };
  const [corroborated] = normalizeItems([common], mit, source, feedUrl, editorialTime, [recent]);
  expect(corroborated).toMatchObject({ cluster: { id: recent.id }, prefilter: { decision: "pass" } });
  const [ambiguous] = normalizeItems([{ ...common, description: "Annual visitor numbers increased in the summer." }],
    mit, source, feedUrl, editorialTime, [recent]);
  expect(ambiguous.cluster.id).not.toBe(recent.id);
  expect(ambiguous.prefilter).toMatchObject({ decision: "hold", reason: "discovery-similarity-ambiguous" });
});

it("requires a current article and image route and applies the keyword prefilter only to complete tokens", () => {
  const [blocked] = normalizeItems([{ ...common, title: "Museum hosts exhibit following fatal accident" }], mit,
    source, feedUrl, editorialTime, []);
  expect(blocked.prefilter).toMatchObject({ decision: "reject", reason: "discovery-keyword" });
  const [restricted] = normalizeItems([common], mit, { ...source, hostPaths: [source.url, common.url] }, feedUrl, editorialTime, []);
  expect(restricted.prefilter).toMatchObject({ decision: "hold", reason: "discovery-image-route" });
  const [category] = normalizeItems([{ ...common, categories: ["Unrecognized category"] }], mit, source, feedUrl, editorialTime, []);
  expect(category.prefilter).toMatchObject({ decision: "hold", reason: "discovery-category" });
});
