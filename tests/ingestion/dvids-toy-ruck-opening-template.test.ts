import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.dvidshub.net/news/580800/carrying-more-than-toys-dc-national-guard-and-partners-march-bring-holiday-hope-hospitalized-children";
const stripesUrl = "https://www.stripes.com/branches/army/2026-12-05/dc-national-guard-toy-ruck-23670895.html";
const archive = process.env.DOBROVINKY_T506_DVIDS_TOY_RUCK_CAPTURE;
const stripes = process.env.DOBROVINKY_T506_DVIDS_TOY_RUCK_STRIPES_CAPTURE;
const headline = "Carrying More Than Toys: D.C. National Guard and Partners March to Bring Holiday Hope to Hospitalized Children";
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archive)("retains the complete DVIDS dispatch with the publisher's RSS timestamp", () => {
  const bytes = readFileSync(archive!);
  expect(sha256(bytes)).toBe("0efbc5319e7130ebdea5bbdfecad79c7da81f692e58687b8c48a0bef20a82e0f");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", headline, byline: "Staff Sgt. Gauret Stearns",
    publishedAt: Date.parse("2026-12-05T21:50:49Z"), figures: [], captions: [],
  } });
  if (result.kind !== "whole") return;
  const { paragraphs, perex } = result.original;
  expect(paragraphs).toHaveLength(17);
  expect(sha256(JSON.stringify(paragraphs))).toBe("c704a41d8c5b38e24ba80dba9156e919e4021836b6045bc89b94b0bf2520eed4");
  expect(perex).toBe(paragraphs[0]);
  expect(paragraphs[0]).toContain("Dec. 5, 2026");
  expect(paragraphs.at(-1)).toMatch(/marched to the children's hospital to deliver the donated gifts/);
});

describe.runIf(!!archive)("the bounded DVIDS dispatch", () => {
  it.each([
    ["a contradictory canonical", "</head>", `<link rel="canonical" href="${stripesUrl}"></head>`],
    ["a contradictory RSS-linked author", '/portfolio/1580278/gauret-stearns">Staff Sgt. Gauret Stearns', '/portfolio/1580278/gauret-stearns">Another Writer'],
    ["a modified posting time", "12.05.2026 16:50", "12.05.2026 17:50"],
    ["the wrong editorial agency", 'href="/unit/jtfdc">Joint Task Force DC', 'href="/unit/jtfdc">Another Agency'],
    ["the wrong Open Graph identity", `property="og:url" content="${url}"`, `property="og:url" content="${stripesUrl}"`],
    ["extra reporting", '<div class="news-body">', '<div class="news-body"><p>Additional reporting.</p>'],
    ["an incomplete ending", "marched to the children's hospital to deliver the donated gifts", "had planned to deliver gifts"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a reader access gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("580800", "580801"), stripesUrl])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});

it.runIf(!!stripes)("keeps the independent Stars and Stripes report held behind its declared access restriction", () => {
  const bytes = readFileSync(stripes!);
  expect(sha256(bytes)).toBe("a1de86acb4be840a47e6d0e8528429d5843fc451c1d1c291ce2c265f0e029d23");
  expect(run(bytes, stripesUrl)).toEqual({ kind: "hold", reason: "paywall" });
  expect(run(bytes)).toEqual({ kind: "hold", reason: "paywall" });
});
