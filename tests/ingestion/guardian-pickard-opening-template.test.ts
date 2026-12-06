import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.theguardian.com/artanddesign/2026/nov/23/theaster-gates-pickard-china-art";
const archive = process.env.DOBROVINKY_T506_GUARDIAN_PICKARD_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Guardian Pickard feature", () => {
  it("keeps the complete observed reporting and private media attribution", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("257fc8fe436bb53bc0888e3d096704b44bdd83e3f96e0ab8dcc3a5d1a8164ccd");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "‘A fight to demand that humans are worth investing in’: Theaster Gates on taking over America’s last porcelain factory",
      byline: "Erin Feher with photographs by Nolis Anderson", publishedAt: Date.parse("2026-11-23T11:00:56Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(18);
    expect(sha256(JSON.stringify(paragraphs))).toBe("80092b61b7f54df1bd20f4f1cfc57db55cc2c35aeffaef0a6dc60a9f9dc40002");
    expect(captions).toHaveLength(4);
    expect(sha256(JSON.stringify(captions))).toBe("a11b3d3211c8e2e65001d222cb7c4305c2e4688973e3a400eadd25caa0d77e61");
    expect(captions[0]).toContain("Photograph: Nolis Anderson/The Guardian");
    expect(perex).toContain("60,0000 sq ft"); // Verbatim source deck typo; body gives 60,000.
    expect(paragraphs[0]).toContain("60,000 sq ft");
    expect(paragraphs[3]).toContain("In September");
    expect(paragraphs[16]).toContain("if we return in a year");
    expect(paragraphs.join(" ")).not.toContain("Read more");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another publication date", "2026-11-23T11:00:56.000Z", "2026-11-24T11:00:56.000Z"],
    ["another body date", "In September, <a href=", "In October, <a href="],
    ["another credit", "Photograph: Nolis Anderson/The Guardian", "Photograph: Another Person/The Guardian"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url + "-other"])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
