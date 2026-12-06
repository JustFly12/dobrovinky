import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://news.mongabay.com/2026/11/in-the-bolivian-andes-indigenous-women-plant-native-trees-to-restore-water-sources/";
const syndicatedUrl = "https://nit.com.au/25-11-2026/27709/in-the-bolivian-andes-indigenous-women-plant-native-trees-to-restore-water-sources";
const headline = "In the Bolivian Andes, Indigenous women plant native trees to restore water sources";
const archive = process.env.DOBROVINKY_T506_MONGABAY_BOLIVIA_CAPTURE;
const syndicate = process.env.DOBROVINKY_T506_MONGABAY_BOLIVIA_SYNDICATED_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archive)("retains the complete Bolivia report and credits the identified reporter", () => {
  const bytes = readFileSync(archive!);
  expect(sha256(bytes)).toBe("308492dd70dfc74ee3d06ae053b1054af384553ae4968af00dcffd5f82fb90e4");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", headline, byline: "Benjamin Swift", figures: [],
    perex: expect.stringMatching(/^The bare ridges of the Tunari mountain range/),
    publishedAt: Date.parse("2026-11-24T15:14:40Z"),
  } });
  if (result.kind !== "whole") return;
  const { paragraphs, captions, perex } = result.original;
  expect(paragraphs).toHaveLength(38);
  expect(sha256(JSON.stringify(paragraphs))).toBe("b4138a1451c2bcf7e83de8fd287cc37037339464a7778759dd8585cf6ff3a84c");
  expect(paragraphs[2]).toContain("the scale and sustainability of the impact remains to be seen");
  expect(paragraphs[4]).toBe(perex);
  expect(paragraphs.some(text => text.includes("nearly 500,000 seedlings, according to Rosmery Ayala"))).toBe(true);
  expect(paragraphs.some(text => text.startsWith("Still, it will be years before the reforestation efforts can deliver substantial benefits"))).toBe(true);
  expect(paragraphs.at(-2)).toBe("Citation:");
  expect(paragraphs.at(-1)).toMatch(/10\.5194\/bg-23-4641-2026$/);
  expect(captions).toHaveLength(6);
  expect(sha256(JSON.stringify(captions))).toBe("e61d59c67fa9c9d946fd330c1cc41766a3ebc2a31b193367d36ed549aafa7585");
  expect(captions.at(-1)).toMatch(/will serve as a daycare center.*Image by Benjamin Swift\.$/);
  expect(paragraphs.join(" ")).not.toMatch(/DRC’s Critical Minerals Moment|Share this article|FEEDBACK:/);
});

describe.runIf(!!archive)("the bounded Mongabay Bolivia response", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["an altered reporter", "byline-benjamin-swift", "byline-alexandra-popescu"],
    ["an altered editor credit", "Senior Editor - Latin America", "Co-reporter"],
    ["a different author account", 'name="author" content="Alexandra Popescu"', 'name="author" content="Other Person"'],
    ["a conflicting citation author", "Benjamin Swift (2026).", "Other Person (2026)."],
    ["a changed comment on water impact", "Still, it will be <a", "Watersheds are already restored. See <a"],
    ["an altered photo caption", "Polylepis seedlings growing in a shade house", "Trees surviving since 2022"],
    ["reporting inside the share dialog", "Share this article</h1>", "Share this article</h1><p>More reporting appeared here.</p>"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url + "amp/", syndicatedUrl])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});

it.runIf(!!syndicate)("holds the independent syndication rather than substituting it for the original", () => {
  const bytes = readFileSync(syndicate!);
  expect(sha256(bytes)).toBe("8f1564856c838809ba03afc10b7e7966302a719441b12be6ffe7875f9edc9ad2");
  expect(run(bytes, "https://nit.com.au/25-11-2026/27709/currentTrack")).toEqual({ kind: "hold", reason: "article-canonical" });
  expect(run(bytes, syndicatedUrl)).toEqual({ kind: "hold", reason: "article-language" });
  expect(run(bytes).kind).toBe("hold");
});
