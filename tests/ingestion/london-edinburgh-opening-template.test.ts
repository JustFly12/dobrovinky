import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const museumUrl = "https://www.londonmuseum.org.uk/about/press/press-releases/london-museum-unveils-new-home-smithfield/";
const libraryUrl = "https://www.edinburgh.gov.uk/news/article/14543/new-liberton-library-opens-doors-to-the-community";
const weeklyUrl = "https://londonweekly.uk/news/smithfield-london-museum-opens-2";
const museumArchive = process.env.DOBROVINKY_T506_LONDON_MUSEUM_CAPTURE;
const libraryArchive = process.env.DOBROVINKY_T506_EDINBURGH_LIBERTON_CAPTURE;
const weeklyArchive = process.env.DOBROVINKY_T506_LONDON_WEEKLY_CONTROL_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function replay(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!museumArchive)("exact original London Museum Smithfield press release", () => {
  it("preserves the full announced programme and the source image credits without admitting the image files", () => {
    const bytes = readFileSync(museumArchive!);
    expect(sha256(bytes)).toBe("35c66a6c284cc0a8985e3b2b22b1a309fc392f14b76057e6b157d98df1179b5d");
    const result = replay(bytes, museumUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: museumUrl, headline: "London Museum unveils new home in Smithfield", language: "en",
      byline: "London Museum", publishedAt: Date.UTC(2026, 10, 24), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex, captions } = result.original;
    expect(paragraphs).toHaveLength(42);
    expect(sha256(JSON.stringify(paragraphs))).toBe("b40d62b143eaf0a66d1da51cf32ae6ed78cd08a5d497576e11d0973f11166ee1");
    expect(captions).toHaveLength(5);
    expect(sha256(JSON.stringify(captions))).toBe("865dc3dea713c1162c0310fef4832ff3ac00ec196a2542d4871e82d3193f1415");
    expect(captions.every(caption => caption.endsWith("Photo by Hufton + Crow."))).toBe(true);
    expect(perex).toBe(paragraphs[6]);
    expect(paragraphs[7]).toMatch(/£437m project/);
    expect(paragraphs[17]).toMatch(/London Tastes/);
    expect(paragraphs[40]).toMatch(/free permanent galleries in the General Market on 28 November 2026/);
    expect(paragraphs[41]).toMatch(/Poultry Market.*opens in 2028/);
    expect(paragraphs.join(" ")).not.toMatch(/Notes to Editors|For media enquiries|About London Museum/);
  });

  it.each([
    ["a competing canonical", "</head>", '<link rel="canonical" href="https://www.londonmuseum.org.uk/"></head>'],
    ["a different source date", "Tue 24 Nov 2026", "Sat 28 Nov 2026"],
    ["a changed project cost", "£437m project", "£100m project"],
    ["a changed caption credit", "Photo by Hufton + Crow.", "Photo by Someone Else."],
    ["a changed expansion date", "opens in 2028", "opens in 2026"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a paywall", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const raw = readFileSync(museumArchive!, "utf8");
    expect(raw.includes(before)).toBe(true);
    expect(replay(raw.replace(before, after), museumUrl).kind).toBe("hold");
  });
});

describe.runIf(!!libraryArchive)("exact official Edinburgh Liberton opening", () => {
  it("retains the complete release, attribution, public services, quotes and hours", () => {
    const bytes = readFileSync(libraryArchive!);
    expect(sha256(bytes)).toBe("86355db5e584861539eeaa9fef1f0fd29ec4b193fac994c8dd1da637f07c1ecc");
    const result = replay(bytes, libraryUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: libraryUrl, headline: "New Liberton Library opens doors to the community", language: "en",
      byline: "The City of Edinburgh Council", publishedAt: Date.UTC(2026, 10, 30), figures: [], captions: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(11);
    expect(sha256(JSON.stringify(paragraphs))).toBe("35b92ccf6a5e96f4900d7fd186b34387e2ce8807fc911fcc49fa14819a4faf91");
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toMatch(/officially opened today \(Monday 30 November\)/);
    expect(paragraphs[1]).toMatch(/Community Campus at Liberton High School.*first public library in Edinburgh/);
    expect(paragraphs[4]).toMatch(/over 12,500 titles.*Wi-Fi and computers/);
    expect(paragraphs[6]).toMatch(/^Councillor Margaret Graham/);
    expect(paragraphs[9]).toMatch(/^I look forward/);
    expect(paragraphs[10]).toMatch(/Saturday 10am-4pm/);
    expect(paragraphs.join(" ")).not.toMatch(/Share on Twitter|Published: November/);
  });

  it.each([
    ["a competing canonical", `rel="canonical" href="${libraryUrl}"`, 'rel="canonical" href="https://www.edinburgh.gov.uk/"'],
    ["a changed publication date", "November 30th 2026", "August 14th 2026"],
    ["a substituted quote attribution", "Councillor Margaret Graham", "Another Councillor"],
    ["a changed collection size", "12,500 titles", "10,000 titles"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a paywall", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const raw = readFileSync(libraryArchive!, "utf8");
    expect(raw.includes(before)).toBe(true);
    expect(replay(raw.replace(before, after), libraryUrl).kind).toBe("hold");
  });
});

it.runIf(!!museumArchive && !!libraryArchive)("holds with changed source paths and swapped archive bytes", () => {
  const museum = readFileSync(museumArchive!);
  const library = readFileSync(libraryArchive!);
  for (const [bytes, address] of [
    [museum, libraryUrl], [library, museumUrl], [museum, museumUrl + "?page=2"], [library, libraryUrl + "?page=2"],
  ] as const) expect(replay(bytes, address).kind).toBe("hold");
});

it.runIf(!!weeklyArchive)("preserves the separate derivative London Weekly hold", () => {
  const bytes = readFileSync(weeklyArchive!);
  expect(sha256(bytes)).toBe("ce8a7100c067f844239ac2e740e4d1b187ae0d5348c5163881dfb09e70628b20");
  expect(replay(bytes, weeklyUrl)).toEqual({ kind: "hold", reason: "partial-extraction" });
  expect(replay(bytes, museumUrl).kind).toBe("hold");
});
