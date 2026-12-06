import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const npca = "https://www.npca.org/articles/11568-a-rare-fish-on-the-rebound";
const mongabay = "https://news.mongabay.com/2026/12/tiny-pacific-seabird-bounces-back-300-fold-on-vital-breeding-island-after-nearly-half-a-century/";
const npcaCapture = process.env.DOBROVINKY_T506_NPCA_PUPFISH_CAPTURE;
const mongabayCapture = process.env.DOBROVINKY_T506_MONGABAY_PETREL_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!npcaCapture)("the exact NPCA Devils Hole pupfish report", () => {
  it("keeps all 11 narrative paragraphs and three credited private captions", () => {
    const bytes = readFileSync(npcaCapture!);
    expect(sha256(bytes)).toBe("657a72be7b79039e9a48bc8f028c64f60bceae600622ff386f46b695b5973fb2");
    const result = run(bytes, npca);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: npca, language: "en", headline: "A Rare Fish on the Rebound?", byline: "Linda Coutant",
      publishedAt: Date.parse("2026-12-03"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(11);
    expect(sha256(JSON.stringify(paragraphs))).toBe("c1e62700590eed68e2609e760b39593a331c84639b4ad94d8fb0e371e16ca91a");
    expect(captions).toHaveLength(3);
    expect(sha256(JSON.stringify(captions))).toBe("ff127be2bb00c6a913892d7357a0d12115b0c23a0f713251be9892ca0a8224a1");
    expect(perex).toContain("offers encouragement for the long-term survival");
    expect(paragraphs[3]).toContain("nearly double the 77 fish observed this spring and about double the 69 recorded in fall 2025");
    expect(paragraphs.some(text => text.includes("naturally fluctuate"))).toBe(true);
    expect(captions[1]).toContain("NPS / Kurt Moses");
    expect(captions[2]).toContain("USFWS / Olin Feuerbacher");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${npca}"></head>`],
    ["another date", "Dec  3, 2026", "Dec  4, 2026"],
    ["another author", "Linda Coutant", "Other Reporter"],
    ["a changed copyright", "Olin Feuerbacher", "Other Photographer"],
    ["a removed report", "Using scuba divers", "Broken report passage"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(npcaCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), npca).kind).toBe("hold");
  });

  it.each([npca + "?page=2", mongabay])("does not transfer the response to %s", address => {
    expect(run(readFileSync(npcaCapture!), address).kind).toBe("hold");
  });
});

describe.runIf(!!mongabayCapture)("the exact Mongabay Choros Island report", () => {
  it("keeps the complete body, study citation and all six credited private captions", () => {
    const bytes = readFileSync(mongabayCapture!);
    expect(sha256(bytes)).toBe("77fe0657b86b6d1caa916a6ce35b49e3ecddbc216bae0c63cbca98dcda7f851a");
    const result = run(bytes, mongabay);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: mongabay, language: "en", headline: "Tiny Pacific seabird bounces back 300-fold on vital breeding island after nearly half a century",
      byline: "Jeremy Hance", publishedAt: Date.parse("2026-12-03T09:53:11Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(26);
    expect(sha256(JSON.stringify(paragraphs))).toBe("2bb272dcfb982f01b05045b8549e64df16ecaeffb5bcac48234e88e76a861396");
    expect(captions).toHaveLength(6);
    expect(sha256(JSON.stringify(captions))).toBe("166faaf958d59ef7fb3e567d005a8ea8d3e889df29a7f010c9c5f392b1c338e3");
    expect(perex).toBe(paragraphs[3]);
    expect(paragraphs.some(text => text.includes("estimated that 90,000 pairs"))).toBe(true);
    expect(paragraphs.some(text => text.includes("light pollution from the nearby mainland"))).toBe(true);
    expect(paragraphs.at(-1)).toContain("doi:10.5038/2074-1235.54.2.1721");
    expect(captions[0]).toContain("David F. Belmonte via iNaturalist (CC BY 4.0)");
    expect(captions.at(-1)).toContain("Ecología y Diversidad de Aves Marinas");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${mongabay}"></head>`],
    ["another date", "3 Dec 2026", "4 Dec 2026"],
    ["another editor account", "Autumn Spanne", "Other Editor"],
    ["a changed copyright", "David F. Belmonte", "Other Photographer"],
    ["a removed report", "The researchers didn’t count", "Broken report passage"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(mongabayCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), mongabay).kind).toBe("hold");
  });

  it.each([mongabay + "?page=2", npca])("does not transfer the response to %s", address => {
    expect(run(readFileSync(mongabayCapture!), address).kind).toBe("hold");
  });
});
