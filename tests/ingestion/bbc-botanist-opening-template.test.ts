import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.bbc.co.uk/news/articles/c6vg2vw4mee9o";
const archive = process.env.DOBROVINKY_T506_BBC_BOTANIST_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function replay(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("bounded BBC North Pennines botanist report", () => {
  it("replays the complete visible report and captions while excluding BBC site furniture and image files", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("0234044039dffc7dbc57f1845a7928bf9cefeb082a5f9b66ca4752ad3ff7f3c9");
    const result = replay(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Pamela Tickell", figures: [],
      headline: "Scientist, 100, protects rare plant 70 years on",
      perex: "A 100-year-old scientist has been working to protect some of Britain's rarest wildflowers, marking 70 years since her first survey of the plant.",
      publishedAt: Date.parse("2026-11-30T06:09:29.338Z"),
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions } = result.original;
    expect(paragraphs).toHaveLength(17);
    expect(sha256(JSON.stringify(paragraphs))).toBe("e0d734c091d8ac2da451c30ab4b1f797a141a60904a6db9e1946a0e75718ecc2");
    expect(captions).toEqual([
      "Dr Margaret Bradshaw has been out surveying rare Lady's mantle plants",
      "Alchemilla acutiloba, a rare species of Lady's mantle, is part of the conservation project",
      "There are also invasive species of Lady's mantle, Alchemilla mollis",
      'Meg Bamford said the rare species were "quite tricky" to identify',
    ].map(caption => caption + " (Image source, North Pennines National Landscape)"));
    expect(sha256(JSON.stringify(captions))).toBe("f884144436cdae9c865ff3056526176137114e45e0510e75c49406256537fe97");
    expect(paragraphs[1]).toMatch(/has been out with the North Pennines National Landscape/);
    expect(paragraphs[2]).toMatch(/£247,440.*five rare species/);
    expect(paragraphs[4]).toMatch(/runs until 2029/);
    expect(paragraphs[16]).toMatch(/Funding was provided.*Teesdale Special Flora Research and Conservation Trust/);
    expect(paragraphs.join(" ")).not.toMatch(/Follow BBC Tees|Get in touch|Related topics|More on this story/);
  });

  it.each([
    ["a different canonical", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://www.bbc.co.uk/news/"'],
    ["a competing social headline", "Wildflowers in Teesdale and Weardale protected by 100-year-old scientist", "Another BBC story"],
    ["a disputed timestamp", "2026-11-30T06:09:29.338Z", "2026-12-01T06:09:29.338Z"],
    ["a distinct byline", "Pamela Tickell", "Another Reporter"],
    ["changed project funding", "£247,440", "£100,000"],
    ["changed caption", "Meg Bamford said the rare species were", "Another person said the rare species were"],
    ["unavailable publisher state", "window.__INITIAL_DATA__=", "window.__UNAVAILABLE__="],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a subscriber gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(before)).toBe(true);
    expect(replay(raw.replace(before, after)).kind).toBe("hold");
  });

  it.each([
    url + "?page=2",
    "https://www.bbc.com/news/articles/c6vg2vw4mee9o",
    "https://www.bbc.co.uk/news/articles/cvlyj6n830wyo",
  ])("keeps the archive scoped when served at %s", address => {
    expect(replay(readFileSync(archive!), address).kind).toBe("hold");
  });
});
