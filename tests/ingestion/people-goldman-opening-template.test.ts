import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://people.com/69-year-old-mom-graduates-law-school-nearly-50-years-after-dropping-out-exclusive-12268508";
const archive = process.env.DOBROVINKY_T506_PEOPLE_GOLDMAN_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact PEOPLE Bonnie Goldman profile", () => {
  it("keeps all reporting, the independent visible deck, both bylines, and seven private caption positions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("d6c33e06ab477a901b89656e6bc5527cde6a494681d5d69e699dfb05804d1396");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Toria Sheffield, Nicholas Rice",
      headline: "Mom, 69, Graduates from Law School Nearly 50 Years After Dropping Out — with Her 92-Year-Old Mother Cheering (Exclusive)",
      perex: "“Life is short, and you have to grab everything you can from it,” Bonnie Goldman tells PEOPLE",
      publishedAt: Date.parse("2026-11-22T18:00:00-05:00"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions } = result.original;
    expect(paragraphs).toHaveLength(38);
    expect(sha256(JSON.stringify(paragraphs.slice(3)))).toBe("63a948969d2fbe2091b381094c052e066a7322f2d8c46d0545a68dc26d73ffe1");
    expect(sha256(JSON.stringify(paragraphs))).toBe("11ca1325630ca2488f1a782b59aab0cdb714c391afe852c851c5052398f6121f");
    expect(captions).toHaveLength(7);
    expect(sha256(JSON.stringify(captions))).toBe("ad47b8788a66c6caf1be6709a10c2feb5e6b634f45604d84aa47eb0169f5409b");
    expect(paragraphs[0]).toContain("on May 22, just weeks before turning 69");
    expect(paragraphs[13]).toContain("who turned 92 at the end of May");
    expect(paragraphs[22]).toContain("a staff editor at Entertainment Weekly");
    expect(paragraphs[27]).toContain("her mother — now 92 —");
    expect(paragraphs.join(" ")).not.toMatch(/graduating from Rutgers Law School in June|Subscribe Now|Related Stories/);
  });

  it.each([
    ["a contradictory source", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://people.com/different-profile"'],
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a changed byline", "Nicholas Rice", "Another Reporter"],
    ["a changed publication date", "2026-11-22T18:00:00-05:00", "2026-11-22T23:00:00-05:00"],
    ["a changed graduation date", "on May 22", "on June 22"],
    ["a removed publication affiliation", "a staff editor at <em>Entertainment Weekly</em>", "a former staff editor"],
    ["a changed caption", "Courtesy of Bonnie Goldman", "Courtesy of an unrelated person"],
    ["a competing access gate", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a conflicting summary", "NEED TO KNOW", "Paid advertising"],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("69-year-old-mom", "different-profile")])("does not transfer the capture to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
