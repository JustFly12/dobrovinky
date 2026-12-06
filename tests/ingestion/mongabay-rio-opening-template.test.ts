import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://news.mongabay.com/2026/12/digital-photography-and-ai-help-researchers-document-humpback-whales-comeback-in-rio/";
const otherMongabay = "https://news.mongabay.com/2026/12/tiny-pacific-seabird-bounces-back-300-fold-on-vital-breeding-island-after-nearly-half-a-century/";
const archive = process.env.DOBROVINKY_T506_MONGABAY_RIO_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Mongabay Rio whale report", () => {
  it("keeps all 40 reporting blocks, caveats and nine credited private captions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("42e2d10c7c1c9951d360ef3905204dc7e8b383e7e8793c3832dd77999f7b52a0");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "Digital photography and AI help researchers document humpback whales’ comeback in Rio",
      byline: "Karla Mendes", publishedAt: Date.parse("2026-12-03T11:47:29Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(40);
    expect(sha256(JSON.stringify(paragraphs))).toBe("533515c84c5ea4201047841113fd34d12db791e5e24aa92c970426e94a44aee1");
    expect(captions).toHaveLength(9);
    expect(sha256(JSON.stringify(captions))).toBe("bc1580e36d5c00412b264b29ad34343c31e6b1415682bc2e0c1d554d978ea1d0");
    expect(perex).toBe(paragraphs[4]);
    expect(paragraphs.some(text => text.includes("human confirmation remains important"))).toBe(true);
    expect(paragraphs.some(text => text.includes("she wonders if it’s a climate-driven early migration"))).toBe(true);
    expect(paragraphs.some(text => text.includes("Mongabay witnessed a whale trapped in a fishing net"))).toBe(true);
    expect(paragraphs).toContain("Key migration corridor");
    expect(captions.filter(text => text.endsWith("(CC BY-NC 4.0)."))).toHaveLength(3);
    expect(captions[0]).toContain("Liliane Lodi/Ilhas do Rio");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another publication date", "2026-12-03T11:47:29+00:00", "2026-12-04T11:47:29+00:00"],
    ["another editor account", "Rebecca Kessler", "Other Editor"],
    ["a changed license", "CC BY-NC 4.0", "CC BY 4.0"],
    ["a changed distress report", "Mongabay witnessed a whale trapped", "Mongabay did not see a whale trapped"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", otherMongabay])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
