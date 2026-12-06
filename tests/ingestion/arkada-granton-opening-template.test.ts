import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const arkadaUrl = "https://www.mesto-kromeriz.cz/aktuality/detail/arkada-chce-byt-mistem-pro-napady-setkavani-a-volny-cas";
const grantonUrl = "https://www.edinburgh.gov.uk/news/article/14548/new-skills-hub-offers-construction-qualifications-for-school-pupils";
const libertonUrl = "https://www.edinburgh.gov.uk/news/article/14543/new-liberton-library-opens-doors-to-the-community";
const arkadaArchive = process.env.DOBROVINKY_T506_KROMERIZ_ARKADA_CAPTURE;
const grantonArchive = process.env.DOBROVINKY_T506_EDINBURGH_GRANTON_CAPTURE;
const libertonArchive = process.env.DOBROVINKY_T506_EDINBURGH_LIBERTON_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function replay(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!arkadaArchive)("exact Kroměříž Arkáda opening report", () => {
  it("preserves the visible opening lead, author and separate booking terms", () => {
    const bytes = readFileSync(arkadaArchive!);
    expect(sha256(bytes)).toBe("813f0a1b69cd945afe35f6a19295e671576e4e31bf2054e06dfe799de472e043");
    const result = replay(bytes, arkadaUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: arkadaUrl, headline: "Arkáda chce být místem pro nápady, setkávání a volný čas", language: "cs",
      byline: "Šárka Kučerová", publishedAt: Date.UTC(2026, 9, 14), figures: [], captions: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(5);
    expect(sha256(JSON.stringify(paragraphs))).toBe("4bf80b8a6f52a8e8a0b5168a8046e276606a9c6a61c7c7d22c697bd2efbeb842");
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toMatch(/ve čtvrtek 8\. října, od tohoto data je Arkáda zájemcům k dispozici/);
    expect(paragraphs[2]).toMatch(/od 14 do 19 hodin, kdy mohou přijít bez předchozí rezervace/);
    expect(paragraphs[3]).toMatch(/rodinných oslav a setkání/);
    expect(paragraphs[4]).toMatch(/akce nebude mít komerční charakter.*pronájem prostor komunitního centra zdarma/);
    expect(paragraphs.join(" ")).not.toMatch(/Realizace webu ERIGO/);
  });

  it.each([
    ["a competing canonical", `rel="canonical" href="${arkadaUrl}"`, 'rel="canonical" href="https://www.mesto-kromeriz.cz/"'],
    ["a different source date", 'datetime="2026-10-14"', 'datetime="2026-10-08"'],
    ["a changed opening date", "ve čtvrtek 8. října", "ve středu 7. října"],
    ["a different visible author", "Šárka Kučerová", "Jiný autor"],
    ["a changed booking restriction", "nebude mít komerční charakter", "bude mít komerční charakter"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a paywall", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const raw = readFileSync(arkadaArchive!, "utf8");
    expect(raw.includes(before)).toBe(true);
    expect(replay(raw.replace(before, after), arkadaUrl).kind).toBe("hold");
  });
});

describe.runIf(!!grantonArchive)("exact Edinburgh Granton construction skills report", () => {
  it("preserves the precise opening, qualification pathways, citywide reporting and all quote attributions", () => {
    const bytes = readFileSync(grantonArchive!);
    expect(sha256(bytes)).toBe("ab639d7d04082e39e2cba8ecb63fa61883f11e9112b249337835de17e46506e0");
    const result = replay(bytes, grantonUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: grantonUrl, headline: "New skills hub offers construction qualifications for school pupils", language: "en",
      byline: "The City of Edinburgh Council", publishedAt: Date.UTC(2026, 11, 2), figures: [], captions: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(19);
    expect(sha256(JSON.stringify(paragraphs))).toBe("522f9f83ba0d4f4fda44a31c6fd981d1261bb61a600b4c1812a4a380e474dd3a");
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toMatch(/has opened in Granton/);
    expect(paragraphs[2]).toMatch(/guaranteed place in the related college course or help them gain an apprenticeship/);
    expect(paragraphs[5]).toMatch(/started the construction course in August/);
    expect(paragraphs[7]).toMatch(/^Across educational establishments in the city.*914 in 2023 to 2216 in 2026/);
    expect([paragraphs[8], paragraphs[12], paragraphs[15]].join(" ")).toMatch(/Jane Meagher.*Michael Palethorpe.*Ryan Deighan/);
    expect(paragraphs[16]).toMatch(/five school groups each week/);
    expect(paragraphs[18]).toMatch(/apprenticeship opportunities/);
  });

  it.each([
    ["a competing canonical", `rel="canonical" href="${grantonUrl}"`, 'rel="canonical" href="https://www.edinburgh.gov.uk/"'],
    ["a changed publication date", "December 2nd 2026", "August 2nd 2026"],
    ["a changed progression promise", "in the related college course", "in an apprenticeship"],
    ["a changed statistical scope", "Across educational establishments in the city", "At the Granton site"],
    ["a changed spokesperson", "Ryan Deighan", "Another Spokesperson"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a paywall", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const raw = readFileSync(grantonArchive!, "utf8");
    expect(raw.includes(before)).toBe(true);
    expect(replay(raw.replace(before, after), grantonUrl).kind).toBe("hold");
  });
});

it.runIf(!!grantonArchive && !!libertonArchive)("keeps both Edinburgh releases scoped to their respective archives", () => {
  const granton = readFileSync(grantonArchive!);
  const liberton = readFileSync(libertonArchive!);
  expect(replay(granton, grantonUrl).kind).toBe("whole");
  expect(replay(liberton, libertonUrl).kind).toBe("whole");
  expect(replay(granton, libertonUrl).kind).toBe("hold");
  expect(replay(liberton, grantonUrl).kind).toBe("hold");
});
