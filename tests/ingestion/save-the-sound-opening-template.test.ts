import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.savethesound.org/stay-informed/press-releases/3800-acres-at-colebrook-reservoir-permanently-protected/";
const headline = "3,800 Acres at Colebrook Reservoir Permanently Protected";
const archive = process.env.DOBROVINKY_T506_SAVE_THE_SOUND_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archive)("retains the complete Colebrook release, including conservation funding and stewardship", () => {
  const bytes = readFileSync(archive!);
  expect(sha256(bytes)).toBe("752ca49bce34a54616b8d8427f559f2ed34dbc55545eeb61b995373f3d10da00");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", headline, byline: undefined, figures: [], captions: [],
    perex: "MDC, NCLC, and Save the Sound complete landmark conservation effort protecting forest and watershed lands in Northwest Connecticut",
    publishedAt: Date.parse("2026-12-01T17:49:16Z"),
  } });
  if (result.kind !== "whole") return;
  const { paragraphs } = result.original;
  expect(paragraphs).toHaveLength(20);
  expect(sha256(JSON.stringify(paragraphs))).toBe("2c4cd8f31dbff57e9765066b605666baaccb2f5c33a0b6f399e3668529dcff6c");
  expect(paragraphs[0]).toMatch(/November 30, 2026.*filing of the conservation easement/);
  expect(paragraphs[1]).toMatch(/\$750,000.*Connecticut.*\$250,000.*Massachusetts/);
  expect(paragraphs[15]).toMatch(/Urban Act Grant Program.*\$725,000/);
  expect(paragraphs[17]).toContain("permanent stewardship responsibility");
  expect(paragraphs.at(-1)).toMatch(/formal event.*being planned/);
  expect(paragraphs.some(text => text.includes("Sign up to stay informed") || text.startsWith("Photo credit:"))).toBe(false);
});

describe.runIf(!!archive)("the bounded Save the Sound response", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a changed visible headline", `<h1>${headline}</h1>`, "<h1>Another release</h1>"],
    ["a changed publication minute", "2026-12-01T17:49:16+00:00", "2026-12-01T18:49:16+00:00"],
    ["a changed published day", 'datetime="2026-12-01"', 'datetime="2026-11-30"'],
    ["a changed grant", "$725,000", "$700,000"],
    ["a competing content region", '<div id="content" class="content">', '<div id="content" class="content">Unverified report</div><div id="content" class="content">'],
    ["a competing photo-caption report", "Photo credit: Jerry Monkman", "Unverified reporting from Jerry Monkman"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a subscriber gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("3800-acres", "3900-acres"), url.replace("www.savethesound.org", "example.org")])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});

const independent = [
  [process.env.DOBROVINKY_T506_SAVE_THE_SOUND_NEWSTIMES_CAPTURE,
    "https://www.newstimes.com/news/article/colebrook-conservation-deal-3800-acres-22558506.php",
    "325755d9ed3196d157fdae30d276908e7bf2928a8a5b21b3fe1d761f5bd11cc9"],
  [process.env.DOBROVINKY_T506_SAVE_THE_SOUND_CTPOST_CAPTURE,
    "https://www.connecticutpost.com/news/article/colebrook-conservation-deal-3800-acres-22558506.php",
    "dd5cc388258bc94d1a7e821b8cd90569bc3795dec332b9adefc40f164f2c6f7f"],
] as const;

for (const [path, address, digest] of independent) {
  it.runIf(!!path)(`keeps the publisher paywall at ${address}`, () => {
    const bytes = readFileSync(path!);
    expect(sha256(bytes)).toBe(digest);
    expect(run(bytes, address)).toEqual({ kind: "hold", reason: "paywall" });
    expect(run(bytes)).toEqual({ kind: "hold", reason: "paywall" });
  });
}
