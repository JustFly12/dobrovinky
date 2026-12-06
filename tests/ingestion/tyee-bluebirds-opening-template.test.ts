import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://thetyee.ca/News/2026/09/16/Bluebirds-Extinct-Vancouver-Island-Now-Back/";
const archive = process.env.DOBROVINKY_T506_TYEE_BLUEBIRDS_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Tyee Cowichan bluebird report", () => {
  it("keeps all 59 reporting blocks, the date, and four credited private captions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("98d55950b16929584ed47f043e9f3476191dcbe87af1db39ca40878ad9c2393f");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "Bluebirds Went Extinct on Vancouver Island. Now They’re Back",
      byline: "Sarah Cox", publishedAt: Date.parse("2026-09-16"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(59);
    expect(sha256(JSON.stringify(paragraphs))).toBe("84d321d9e2d2509c7962c2ddc50dc3680ad60c79b74931aba15f09d79a185b5c");
    expect(captions).toHaveLength(4);
    expect(sha256(JSON.stringify(captions))).toBe("702884411257bd63aaf03d4acf4dd53be8d7c66d84c99102a72a6b0be5d469ae");
    expect(captions.map(caption => caption.split("Photo by ")[1])).toEqual([
      "Pauliina Saarinen Photography.", "Sarah Hughes.", "Sarah Hughes.", "Pauliina Saarinen Photography.",
    ]);
    expect(perex).toMatch(/^Seventy landowners and many other volunteers/);
    expect(paragraphs).toContain("Steps towards a success story");
    expect(paragraphs[36]).toContain("30 adult bluebirds were documented nesting");
    expect(paragraphs[36]).toContain("they produced 126 young");
    expect(paragraphs[56]).toContain("still have time to recover");
    expect(paragraphs.join(" ")).not.toMatch(/Click here to support|RELATED STORIES|Eight More Books/);
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another language", 'name="DC.language"', 'name="DC.language.changed"'],
    ["another publication date", "2026-09-16 00:40:00", "2026-09-17 00:40:00"],
    ["another byline", "Sarah Cox", "Another Reporter"],
    ["an altered count", "they produced 126 young", "they produced 200 young"],
    ["another caption credit", "Photo by Sarah Hughes.", "Photo by Another Person."],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("Now-Back", "Other-Story")])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
