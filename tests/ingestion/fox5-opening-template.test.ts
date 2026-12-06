import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://fox5sandiego.com/news/local-news/san-diego/horses-rescued-tijuana-river-floods-return-home/";
const syndicatedUrl = "https://www.aol.com/articles/dozens-rescued-horses-return-home-015748000.html";
const capturePath = process.env.DOBROVINKY_T506_FOX5_CAPTURE;
const syndicatedPath = process.env.DOBROVINKY_T506_FOX5_SYNDICATED_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!capturePath)("extracts the complete original FOX 5 report and its caveat", () => {
  const bytes = readFileSync(capturePath!);
  expect(sha256(bytes)).toBe("8e7c8d2e88bb74b51da5d8d05edd3bf69cf6001c306a4307157a7f5b090f037d");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", byline: "Dan Plante",
    headline: "Dozens of rescued horses return home to Tijuana River Valley after midnight flood",
    publishedAt: Date.parse("2026-12-05T01:57:48Z"), figures: [], captions: [],
  } });
  if (result.kind !== "whole") return;
  const { paragraphs, perex } = result.original;
  expect(paragraphs).toHaveLength(20);
  expect(sha256(JSON.stringify(paragraphs))).toBe("15aafd335c6eab556eed2f8e693c369bc2a18cf0ac345ae364d0d5a587f22309");
  expect(perex).toBe(paragraphs[0]);
  expect(paragraphs[0]).toContain("more than 40 horses");
  expect(paragraphs.some(paragraph => paragraph.includes("trailer after trailer has made"))).toBe(true);
  expect(paragraphs.at(-2)).toContain("during the midnight evacuation");
  expect(paragraphs.at(-1)).toMatch(/polluted water.*may eventually cause illness\.$/);
});

describe.runIf(!!capturePath)("the fixed FOX 5 response", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a conflicting Open Graph identity", `property="og:url" content="${url}"`, `property="og:url" content="${syndicatedUrl}"`],
    ["a conflicting publishing time", "2026-12-04T17:57:48-08:00", "2026-12-04T18:57:48-08:00"],
    ["an exact horse tally substituted for the reported approximation", "more than 40 horses", "exactly 44 horses"],
    ["a removed health caveat", "may eventually cause illness", "will never cause illness"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a subscriber gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["extra reporting inside the related-story block", "Midnight rescue saves dozens of horses in Tijuana River Valley during storm",
      "Additional reporting reserved for another page"],
    ["a changed snapshot outside the report", "</body>", "<!-- other capture --></body>"],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(capturePath!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("return-home", "other-report"), syndicatedUrl])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(capturePath!), address).kind).toBe("hold"),
  );
});

it.runIf(!!syndicatedPath)("holds the attributed syndicated copy at both publisher addresses", () => {
  const bytes = readFileSync(syndicatedPath!);
  expect(sha256(bytes)).toBe("f76b671047b0c2004db86e4dd71ba9df8be5b38036a11480d1b05f8f9dcd7045");
  expect(run(bytes, syndicatedUrl)).toEqual({ kind: "hold", reason: "article-canonical" });
  expect(run(bytes).kind).toBe("hold");
});
