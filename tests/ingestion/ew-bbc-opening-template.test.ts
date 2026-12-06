import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const ew = "https://ew.com/macaulay-culkin-thanks-home-alone-director-for-treating-him-with-respect-as-kid-12327937";
const bbc = "https://www.bbc.com/news/articles/c6n90vqep2vvo";
const ewCapture = process.env.DOBROVINKY_T506_EW_COLUMBUS_CAPTURE;
const bbcCapture = process.env.DOBROVINKY_T506_BBC_YORK_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!ewCapture)("the exact Entertainment Weekly report", () => {
  it("keeps three summary bullets, ten reporting paragraphs and three credited private captions", () => {
    const bytes = readFileSync(ewCapture!);
    expect(sha256(bytes)).toBe("0c53fdb3deecc9715b68242a03e08024ac6baee9a4c7f90d426fed1d916d2b73");
    const result = run(bytes, ew);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: ew, language: "en", byline: "Derek Lawrence", publishedAt: Date.parse("2026-12-03T18:50:38-05:00"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { headline, perex, paragraphs, captions } = result.original;
    expect(headline).toContain("treating him with ‘respect’ as a kid");
    expect(perex).toBe("The actor was part of celebrating Chris Columbus’ star on the Hollywood Walk of Fame.");
    expect(paragraphs).toHaveLength(13);
    expect(sha256(JSON.stringify(paragraphs))).toBe("f99c3669cee3efb80706a6c125e346d6e17c8e58e8c06eae9272ab2fda43db4c");
    expect(captions).toHaveLength(3);
    expect(sha256(JSON.stringify(captions))).toBe("94a56e42ed0ebf5c3eea83b57c50a675b3901e7b7c688782e3934ee2a7833380");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${ew}"></head>`],
    ["another date", "December 3, 2026 6:50 p.m. ET", "December 4, 2026 6:50 p.m. ET"],
    ["a changed copyright", "Tommaso Boddi/Getty", "Different creator/Getty"],
    ["an omitted report", '<p id="mntl-sc-block_16-0"', '<p hidden id="mntl-sc-block_16-0"'],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(ewCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), ew).kind).toBe("hold");
  });

  it.each([ew + "?page=2", bbc])("does not transfer the response to %s", address => {
    expect(run(readFileSync(ewCapture!), address).kind).toBe("hold");
  });
});

describe.runIf(!!bbcCapture)("the exact international BBC York report", () => {
  it("keeps all 16 reporting paragraphs, both reporter names and all three credited captions", () => {
    const bytes = readFileSync(bbcCapture!);
    expect(sha256(bytes)).toBe("50ecd42c5e40ab4fdb6c51ecedb46b7f09f338f4f45baaab8c0ed2ce3707fad4");
    const result = run(bytes, bbc);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: bbc, language: "en", headline: "Assistance pup awarded 'dogtorate' at graduation",
      byline: "Emily Johnson, Joanita Musisi", publishedAt: Date.parse("2026-11-21T09:18:55.286Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(16);
    expect(sha256(JSON.stringify(paragraphs))).toBe("7aae6f60ab7b2a5b0d098a25fa8844038acf648065431b48de826140a936c7f7");
    expect(captions).toHaveLength(3);
    expect(sha256(JSON.stringify(captions))).toBe("725faeac3bece73fdb018c1a2da867630bd9c51dd62490574e5488a196626f67");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs[3]).toContain("York Minster on Friday");
    expect(paragraphs[5]).toContain('special "Dogtor of Education" certificate');
    expect(captions.every(caption => caption.endsWith("(Image source, York St John University)"))).toBe(true);
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${bbc}"></head>`],
    ["an inconsistent date", 'dateTime="2026-11-21T09:18:55.286Z"', 'dateTime="2026-11-20T09:18:55.286Z"'],
    ["a changed second reporter", "Joanita Musisi", "Other Reporter"],
    ["a changed image credit", ">York St John University</span>", ">Other University</span>"],
    ["a removed reporting block", '<div data-component="text-block"', '<div hidden data-component="text-block"'],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(bbcCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), bbc).kind).toBe("hold");
  });

  it.each([bbc.replace("bbc.com", "bbc.co.uk"), bbc + "?page=2", ew])("does not transfer the response to %s", address => {
    expect(run(readFileSync(bbcCapture!), address).kind).toBe("hold");
  });
});
