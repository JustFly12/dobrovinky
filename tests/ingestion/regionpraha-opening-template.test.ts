import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.regionpraha.cz/zpravodajstvi/ceske-loutkarstvi-ma-svetovy-vyznam-vys-309106/";
const archive = process.env.DOBROVINKY_T506_REGIONPRAHA_CAPTURE;
const museum = process.env.DOBROVINKY_T506_REGIONPRAHA_CONTROL_CAPTURE;
const headline = "České loutkářství má světový význam. Výstava na Florenci představuje téměř stovku loutek";
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archive)("preserves all Prague puppet exhibition reporting and the seven practical details", () => {
  const bytes = readFileSync(archive!);
  expect(sha256(bytes)).toBe("a742759262695f4e6300137953f3a1c8829aa980dc5eba22072ed542d58e41ed");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "cs", byline: "Jiřina Suchorová", headline,
    perex: expect.stringMatching(/^Muzeum Prahy na Florenci představuje téměř stovku loutek/),
    publishedAt: Date.parse("2026-12-01T10:41:00+01:00"), figures: [], captions: [],
  } });
  if (result.kind !== "whole") return;
  const { paragraphs } = result.original;
  expect(paragraphs).toHaveLength(23);
  expect(sha256(JSON.stringify(paragraphs))).toBe("627f13eef19dbaa32cae214649f0c5575f088cd63917c85fff1a545d0afcc012");
  expect(paragraphs[0]).toContain("24. listopadu 2026");
  expect(paragraphs[3]).toMatch(/211 loutek a rekvizit.*43 exponátů/);
  expect(paragraphs[15]).toBe("Praktické informace pro návštěvníky");
  expect(paragraphs[21]).toContain("Vstupné: zdarma");
  expect(paragraphs.at(-1)).toBe("Bezbariérový vstup: přístupný");
});

describe.runIf(!!archive)("the bounded Region Praha response", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a different headline", `<h1>${headline}`, "<h1>Nový titulek"],
    ["a mismatched timestamp", 'datetime="2026-12-01T10:41:00+01:00"', 'datetime="2026-11-24T10:41:00+01:00"'],
    ["a changed collection tally", "211 loutek a rekvizit", "211 loutek"],
    ["a missing visitor fact", "<li>Bezbariérový vstup: přístupný</li>", ""],
    ["a competing body", '<div class="content_detail">', '<div class="content_detail"><p>Další zpráva.</p></div><div class="content_detail">'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a subscription gate", "</body>", '<div class="paywall">Celý článek pouze pro předplatitele</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("309106", "309107"), url.replace("www.regionpraha.cz", "example.org")])(
    "does not transfer the held archive to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});

it.runIf(!!museum)("holds the independent museum event capture when assigned to the news article", () => {
  const bytes = readFileSync(museum!);
  expect(sha256(bytes)).toBe("479a8e7e52f85923fbccfb5354e76f1c7926d15a350222570c625663b6c2b61d");
  expect(run(bytes).kind).toBe("hold");
});
