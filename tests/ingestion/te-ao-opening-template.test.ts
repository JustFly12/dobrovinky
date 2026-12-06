import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const origin = "https://www.teaonews.co.nz";
const disclosure = "LDR is local body journalism co-funded by RNZ and NZ On Air.";
const books = {
  label: "Ōtara board books",
  url: origin + "/2026/12/06/pacific-treasures-come-to-life-in-books-for-little-hands/",
  path: process.env.DOBROVINKY_T506_TE_AO_BOOKS_CAPTURE,
  sha: "1d4fd928d998c9d5fc387f4e38ef166b1b093b3f25cebfd20f9de974820e21e0",
  headline: "Pacific treasures come to life in books for little hands",
  byline: "Taelegalolo'u Mary Afemata, Local Democracy Reporting",
  date: "2026-12-05T17:00:00Z",
  paragraphs: 25,
  body: "d5b42416f32f3e38a1018f4c8885662df75f5f24c3cd88b01f74867cb594f4d9",
  captions: 2,
  captionDigest: "20c10cb758d8bc52f6b8b0362a672e4c17f665e08ca1675ad87d86b325e9b0ff",
  checks: [/Measina a Sāmoa.*Mea Taulima Tuvalu/, /focused on Tongan and Kiribati language and culture, are in development/,
    /Both Moana board books are now available to borrow/],
};
const mussels = {
  label: "Pōrangahau kākahi",
  url: origin + "/2026/12/05/more-than-400-native-freshwater-mussels-found-in-stream-near-porangahau/",
  path: process.env.DOBROVINKY_T506_TE_AO_MUSSELS_CAPTURE,
  sha: "76c8b7fa99a586a9ca9af3e0f4a15df878e259a21d8cba0cf87ef3420765b958",
  headline: "More than 400 native freshwater mussels found in stream near Pōrangahau",
  byline: "Linda Hall, Local Democracy Reporting",
  date: "2026-12-05T01:00:00Z",
  paragraphs: 27,
  body: "d721416bcc9aa8651acaa7620c6122d50b2836b25737fb688698d77e068baa33",
  captions: 1,
  captionDigest: "d07fce14d5f49067e7e0754e70154f6132ab61df6fe59d8fab47769472aa5837",
  checks: [/50m stretch of water revealed more than 400 kākahi/, /Echyridella menziesii.*At Risk – Declining/,
    /those substances could accumulate inside the mussels and potentially make them unsafe/],
};
const waikatoUrl = origin + "/2026/12/03/food-boxes-bring-christmas-cheer-to-waikato-whanau/";
const waikatoPath = process.env.DOBROVINKY_T506_TE_AO_WAIKATO_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

for (const item of [books, mussels]) {
  it.runIf(!!item.path)(`retains every verified block and actual publication instant for ${item.label}`, () => {
    const bytes = readFileSync(item.path!);
    expect(sha256(bytes)).toBe(item.sha);
    const result = run(bytes, item.url);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: item.url, language: "en", headline: item.headline, byline: item.byline,
      publishedAt: Date.parse(item.date), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(item.paragraphs);
    expect(sha256(JSON.stringify(paragraphs))).toBe(item.body);
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs.at(-1)).toBe(disclosure);
    expect(captions).toHaveLength(item.captions);
    expect(sha256(JSON.stringify(captions))).toBe(item.captionDigest);
    for (const match of item.checks) expect(paragraphs.some(text => match.test(text))).toBe(true);
    expect(paragraphs.join(" ")).not.toMatch(/Prefer us on Google|Related Articles|Tags: /);
  });
}

describe.runIf(!!books.path)("the bounded Te Ao report", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${books.url}"></head>`],
    ["a conflicting date", books.date, "2026-12-06T17:00:00Z"],
    ["a conflicting printed author", "Mary Afemata, Local Democracy Reporting", "Anonymous Journalist"],
    ["missing funding disclosure", disclosure, ""],
    ["a competing body block", '<article class="b-article-body">', '<article class="b-article-body"><p>Extra reporting</p>'],
    ["a false availability claim", "Both Moana board books are now available to borrow", "All four Moana books are now available to borrow"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a reader access gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(books.path!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), books.url).kind).toBe("hold");
  });

  it.each([books.url + "?page=2", mussels.url, waikatoUrl])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(books.path!), address).kind).toBe("hold"),
  );
});

it.runIf(!!mussels.path)("holds if the survey bound or conservation caveat is changed", () => {
  const raw = readFileSync(mussels.path!, "utf8");
  for (const [from, to] of [["50m stretch", "50km stretch"], ["At Risk – Declining", "Not Threatened"]]) {
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), mussels.url).kind).toBe("hold");
  }
});

it.runIf(!!waikatoPath)("leaves the unverified same-origin Waikato template held", () => {
  const bytes = readFileSync(waikatoPath!);
  expect(sha256(bytes)).toBe("d25396f534264851fddb4cabcb06206e20e6f5ede29afee56eed6039e80d74ea");
  expect(run(bytes, waikatoUrl)).toEqual({ kind: "hold", reason: "partial-extraction" });
  expect(run(bytes, books.url).kind).toBe("hold");
  expect(run(bytes, mussels.url).kind).toBe("hold");
});
