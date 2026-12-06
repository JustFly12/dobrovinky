import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const mexico = "https://news.mongabay.com/2026/10/aztec-techniques-and-crocodiles-how-biologists-are-restoring-mangroves-in-mexico/";
const choros = "https://news.mongabay.com/2026/12/tiny-pacific-seabird-bounces-back-300-fold-on-vital-breeding-island-after-nearly-half-a-century/";
const manu = "https://manu.pf/2026/11/24/monarque-fatu-iva-quatrieme-naissance-captivite/";
const mexicoCapture = process.env.DOBROVINKY_T506_MONGABAY_MEXICO_CAPTURE;
const manuCapture = process.env.DOBROVINKY_T506_MANU_FATU_IVA_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!mexicoCapture)("the exact Mongabay Mexico mangroves report", () => {
  it("keeps all 46 article blocks, attribution, research caveats and eight credited private captions", () => {
    const bytes = readFileSync(mexicoCapture!);
    expect(sha256(bytes)).toBe("9188e678e6d1e35c720844b27397bf0c7abf7d69b0b531ee74121cd1588f67f3");
    const result = run(bytes, mexico);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: mexico, language: "en", headline: "Aztec methods and crocodiles: How biologists are restoring mangroves in Mexico",
      byline: "Laura Allen", publishedAt: Date.parse("2026-10-30T17:05:17Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(46);
    expect(sha256(JSON.stringify(paragraphs))).toBe("b7d275b8c120c7939a39547866eafe53c47998cc60b74f3a05345199297cd997");
    expect(captions).toHaveLength(8);
    expect(sha256(JSON.stringify(captions))).toBe("dd1a3a4d08b9362167b1c5744079ea2eac0ea35242a66130f7c7fe02b475aa18");
    expect(perex).toBe(paragraphs[4]);
    expect(paragraphs).toEqual(expect.arrayContaining(["An ancient technique", "Return of the crocodiles", "Forests, food and crocodiles", "Citations:"]));
    expect(paragraphs.some(text => text.includes("lack of research supporting claims that crocodiles perform a structural role"))).toBe(true);
    expect(paragraphs.some(text => text.includes("the crocodiles aren’t officially monitored"))).toBe(true);
    expect(paragraphs.some(text => text.includes("Preprint on EcoEvoRxiv"))).toBe(true);
    expect(captions.filter(text => text.endsWith("(CC BY 4.0)."))).toHaveLength(5);
    expect(captions.at(-1)).toContain("Image by Rafael Rodríguez Mesa.");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${mexico}"></head>`],
    ["an inconsistent date", "30 Oct 2026", "31 Oct 2026"],
    ["another editor account", "Morgan Erickson-Davis", "Other Editor"],
    ["a changed license", "CC BY 4.0", "CC BY 3.0"],
    ["a changed caveat", "lack of research supporting claims", "firm scientific evidence confirming claims"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(mexicoCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), mexico).kind).toBe("hold");
  });

  it.each([mexico + "?page=2", choros])("does not transfer the response to %s", address => {
    expect(run(readFileSync(mexicoCapture!), address).kind).toBe("hold");
  });
});

describe.runIf(!!manuCapture)("the exact SOP Manu Fatu Iva release", () => {
  it("keeps all 19 reporting blocks and support disclosures in their French source order", () => {
    const bytes = readFileSync(manuCapture!);
    expect(sha256(bytes)).toBe("dc8e92c2fe9b8187dddfa4adda0ad6f1a16c5d21f7f84795c04b5d4056726b6d");
    const result = run(bytes, manu);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: manu, language: "fr", headline: "Nouvel espoir pour le Monarque de Fatu Iva : un 4e individu né en captivité",
      publishedAt: Date.parse("2026-11-24T19:53:42Z"), figures: [], captions: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex, byline } = result.original;
    expect(byline).toBeUndefined();
    expect(paragraphs).toHaveLength(19);
    expect(sha256(JSON.stringify(paragraphs))).toBe("7215e3320e305d1fe3645b7935a81295ecee35fb2f5c0f33c1771fde70f31a1a");
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toContain("Né le 21 août 2026");
    expect(paragraphs.some(text => text.includes("son premier envol le 12 septembre"))).toBe(true);
    expect(paragraphs.some(text => text.includes("Au 14 octobre 2026"))).toBe(true);
    expect(paragraphs.at(-3)).toContain("cofinancé par le programme LIFE de l’Union européenne et le Fonds Vert");
    expect(paragraphs.at(-2)).toContain("soutien financier de BirdLife International");
    expect(paragraphs.at(-1)).toContain("EAZA Silent Forest");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${manu}"></head>`],
    ["an inconsistent date", "2026-11-24T19:53:42+00:00", "2026-11-25T19:53:42+00:00"],
    ["a changed partner", "Pendl Lab", "Autre organisme"],
    ["a changed status date", "Au 14 octobre 2026", "Au 14 novembre 2026"],
    ["changed title-only count", '"wordCount":14', '"wordCount":16'],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(manuCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), manu).kind).toBe("hold");
  });

  it.each([manu + "?page=2", mexico])("does not transfer the response to %s", address => {
    expect(run(readFileSync(manuCapture!), address).kind).toBe("hold");
  });
});
