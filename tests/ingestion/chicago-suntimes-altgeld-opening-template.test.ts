import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://chicago.suntimes.com/news/2026/12/05/the-city-is-for-everyone-volunteers-help-light-up-altgeld-gardens-for-the-holidays";
const archive = process.env.DOBROVINKY_T506_CHICAGO_ALTGELD_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Chicago Sun-Times Altgeld Gardens archive", () => {
  it("preserves the full ordered report, actual publication instant, and three private photo credits", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("7f94df891b2f722baa34f94272fa5dbdca95ed26c38ef036aaf897dc0e52417d");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Kyra Senese", figures: [],
      headline: "'The city is for everyone': Volunteers help light up Altgeld Gardens for the holidays",
      perex: "Inflatable Santas and snowmen, garland and string lights helped spread holiday cheer to more than 100 homes on Saturday as My Block, My Hood, My City expanded its annual decorating tradition to Altgeld Gardens.",
      publishedAt: Date.parse("2026-12-05T21:10:00-06:00"),
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions } = result.original;
    expect(paragraphs).toHaveLength(26);
    expect(sha256(JSON.stringify(paragraphs))).toBe("d3f0ed56c2a2f239ee62cc048d1d8b5655c1b856158a21dfb44f6ac3fd158fe3");
    expect(paragraphs[4]).toContain("more than 300 turned out");
    expect(paragraphs[5]).toContain("About 125 homes were registered");
    expect(paragraphs[19]).toContain("What they’re looking for is consistency");
    expect(captions).toEqual([
      "Carolyn Royster and Zeus Villaraza, volunteers of My Block, My Hood, My City’s Be a Part of the Light program, set up an inflatable Santa Claus outside a house in Altgeld Gardens. (Photo: Pat Nabong/Sun-Times)",
      "Jahmal Cole, founder and CEO of My Block, My Hood, My City, greets an attendee of the organization’s Be a Part of the Light program in Altgeld Gardens, Saturday, Dec. 5, 2026. (Photo: Pat Nabong/Sun-Times)",
      "Volunteers of My Block, My Hood, My City’s Be a Part of the Light program decorate a house in Altgeld Gardens. (Photo: Pat Nabong/Sun-Times)",
    ]);
  });

  it.each([
    ["a changed canonical", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://chicago.suntimes.com/news/another-story"'],
    ["a changed byline", "Kyra Senese", "Another Reporter"],
    ["a changed displayed timestamp", "1796526600000", "1796526900000"],
    ["a changed attendance count", "more than 300 turned out", "all 500 turned out"],
    ["a changed registration caveat", "About 125 homes were registered", "About 125 homes were decorated"],
    ["a changed caption credit", "Pat Nabong/Sun-Times", "Unknown photographer"],
    ["a nonempty ad slot", '<div class="RTEAdModule">', '<div class="RTEAdModule"><p>Volunteers also visited a second neighborhood.</p>'],
    ["a continuation marker", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a paywall", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace(/the-city-is-for.+$/, "a-different-sun-times-story")])(
    "keeps the replay scoped away from %s", address => {
      expect(run(readFileSync(archive!), address).kind).toBe("hold");
    },
  );
});
