import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const forestUrl = "https://www.firstalert4.com/2026/12/03/ice-skating-returns-forest-park-glade-opens/";
const crayfishUrl = "https://www.gov.uk/government/news/lifeline-for-native-crayfish-as-facility-helps-expand-populations";
const forestArchive = process.env.DOBROVINKY_T506_FIRST_ALERT4_CAPTURE;
const crayfishArchive = process.env.DOBROVINKY_T506_GOVUK_CRAYFISH_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function replay(bytes: Buffer | string, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!forestArchive)("bounded First Alert 4 Forest Park report", () => {
  it("replays the five reporting blocks, attribution and private video caption in source order", () => {
    const bytes = readFileSync(forestArchive!);
    expect(sha256(bytes)).toBe("4399a39563a9b052d7d9297c8f27b2a4cf0dfa7d5f6a23c7f8f0f4e59004be58");
    const result = replay(bytes, forestUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: forestUrl, language: "en", byline: "Meghan Drakas",
      headline: "Ice skating returns to Forest Park as the Glade opens",
      perex: "The former Steinberg Ice Rink now offers ice skating in winter and roller skating in summer",
      publishedAt: Date.parse("2026-12-03T01:05:05.17Z"), figures: [],
      captions: ["Ice skating is back in Forest Park with the opening of the Glade, a 22-acre space that is drawing locals and visitors to the park and the rink"],
    } });
    if (result.kind !== "whole") return;
    expect(result.original.paragraphs).toHaveLength(6);
    expect(sha256(JSON.stringify(result.original.paragraphs))).toBe("b61cf097d34fba8767a565c014bda3fdb6b2468ff92c7f3632c6d16657ccd9d8");
    expect(result.original.paragraphs[4]).toMatch(/telethon on Dec\. 9 will raise funds/);
    expect(result.original.paragraphs[5]).toBe("Copyright 2026 KMOV. All rights reserved.");
  });

  it.each([
    ["canonical disagreement", `rel="canonical" href="${forestUrl}"`, 'rel="canonical" href="https://www.firstalert4.com/"'],
    ["changed date", "2026-12-03T01:05:05.17Z", "2026-12-04T01:05:05.17Z"],
    ["changed attribution", "Meghan Drakas", "Another Author"],
    ["missing narrative", "The project also added to the park’s landscape.", ""],
    ["continuing report", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["subscriber gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const html = readFileSync(forestArchive!, "utf8");
    expect(html.includes(before)).toBe(true);
    expect(replay(html.replace(before, after), forestUrl).kind).toBe("hold");
  });
});

describe.runIf(!!crayfishArchive)("bounded GOV.UK Yorkshire crayfish press release", () => {
  it("replays the full issued release with institutional source, quote attribution, facts and private captions", () => {
    const bytes = readFileSync(crayfishArchive!);
    expect(sha256(bytes)).toBe("072aa77fd4cbe78c3910c44a3ea62c8b74b8716e2db929478d53e536b8a1b3ae");
    const result = replay(bytes, crayfishUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: crayfishUrl, language: "en", byline: "Environment Agency and Natural England",
      headline: "Lifeline for native crayfish as facility helps expand populations",
      perex: "Yorkshire Crayfish Forum steps up work to protect UK’s only native crayfish, the white-clawed crayfish.",
      publishedAt: Date.parse("2026-12-03T16:57:35+00:00"), figures: [],
      captions: ["Image shows one of the white-clawed crayfish",
        "The Environment Agency's Tim Selway prepares to release the native crayfish"],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs } = result.original;
    expect(paragraphs).toHaveLength(37);
    expect(sha256(JSON.stringify(paragraphs))).toBe("ba223e53e103c80086379224c276563fefa7ba9e3c4ceab52a519657f36d6b5f");
    expect(paragraphs[3]).toMatch(/collected 17 endangered crayfish/);
    expect(paragraphs[7]).toMatch(/At the end of November they were released/);
    expect(paragraphs[10]).toMatch(/^Tim Selway/);
    expect(paragraphs[14]).toMatch(/^Steph Renshaw/);
    expect(paragraphs[19]).toMatch(/^Councillor James Gibson/);
    expect(paragraphs[36]).toMatch(/£2.2 million.*£200,000/);
    expect(paragraphs.join(" ")).not.toMatch(/Cookies on GOV.UK|Explore the topic|Share this page/);
  });

  it.each([
    ["canonical disagreement", `href="${crayfishUrl}"`, 'href="https://www.gov.uk/government/news/another-story"'],
    ["changed date", "2026-12-03T16:57:35+00:00", "2026-12-04T16:57:35+00:00"],
    ["changed quote witness", "Steph Renshaw", "Another Spokesperson"],
    ["changed institution attribution", "Environment Agency", "Other Agency"],
    ["changed narrative", "collected 17 endangered crayfish", "collected 70 endangered crayfish"],
    ["continuing report", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["subscriber gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const html = readFileSync(crayfishArchive!, "utf8");
    expect(html.includes(before)).toBe(true);
    expect(replay(html.replace(before, after), crayfishUrl).kind).toBe("hold");
  });
});

it.runIf(!!forestArchive && !!crayfishArchive)("does not admit either archive at another response address", () => {
  const forest = readFileSync(forestArchive!);
  const crayfish = readFileSync(crayfishArchive!);
  for (const [bytes, address] of [
    [forest, crayfishUrl], [crayfish, forestUrl], [forest, forestUrl + "?page=2"], [crayfish, crayfishUrl + "?page=2"],
  ] as const) expect(replay(bytes, address).kind).toBe("hold");
});
