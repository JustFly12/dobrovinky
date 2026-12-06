import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.unioncountylife.com/news/2026/11/summit-s-fountain-baptist-church-erases-1-5m-in-medical-debt";
const hoodlineUrl = "https://hoodline.com/2026/11/summit-church-wipes-out-1-5m-in-medical-debt-for-149-n-j-families/";
const headline = "Summit Church Erases $1.52 Million in Medical Debt for 149 Families";
const archive = process.env.DOBROVINKY_T506_UNION_COUNTY_LIFE_CAPTURE;
const hoodline = process.env.DOBROVINKY_T506_UNION_COUNTY_LIFE_HOODLINE_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archive)("retains the complete Summit narrative, attribution and promotional context", () => {
  const bytes = readFileSync(archive!);
  expect(sha256(bytes)).toBe("8438baa5288d88cc8eef84e33fecab359e58514d3a5bd33201926e8ba19ab587");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", headline, byline: "Maria Torres", figures: [], captions: [],
    publishedAt: Date.parse("2026-11-25T19:18:05.848Z"),
  } });
  if (result.kind !== "whole") return;
  const { paragraphs, perex } = result.original;
  expect(paragraphs).toHaveLength(12);
  expect(sha256(JSON.stringify(paragraphs))).toBe("ff18b066c4f406e29f118765adc78d9122dc980757a0a82ad2e0861cb9b9c185");
  expect(paragraphs[0]).toBe("According to Fountain Baptist Church.");
  expect(paragraphs[1]).toBe(perex);
  expect(paragraphs[1]).toMatch(/\$1,522,779\.05 in medical debt for 149 families/);
  expect(paragraphs[7]).toMatch(/Fountain Futures.*\$3 million campaign.*\$600,000 has been raised so far/);
  expect(paragraphs[8]).toMatch(/Be Whole Mental Health Service.*The intake line is listed as coming soon/);
  expect(paragraphs.at(-2)).toMatch(/^Find more Summit events/);
  expect(paragraphs.at(-1)).toBe("Source: Fountain Baptist Church");
  expect(paragraphs.join(" ")).not.toMatch(/Frequently asked questions|Photo: Tomwsulcer|Boltzmann Collection/);
});

describe.runIf(!!archive)("the bounded Union County Life response", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a different social title", "Summit Church Medical Debt Relief: 149 Families", "Different story"],
    ["a different publication stamp", "2026-11-25T19:18:05.848+00:00", "2026-11-26T19:18:05.848+00:00"],
    ["altered funds raised", "$600,000", "$3 million"],
    ["altered availability of telehealth", "The intake line is listed as coming soon", "The intake line is open"],
    ["a concealed narrative block", "<p>The church also offers", "<p hidden>The church also offers"],
    ["a different source attribution", "According to Fountain Baptist Church", "According to another agency"],
    ["a missing FAQ region marker", 'data-block="faq"', 'data-block="story-body"'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a reader access gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url + "/", hoodlineUrl])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});

it.runIf(!!hoodline)("preserves the independent Hoodline canonical hold", () => {
  const bytes = readFileSync(hoodline!);
  expect(sha256(bytes)).toBe("4e4bb7b5386e8e0609a94340592063a09acd3d345525e4b789c9b220b4cc3db3");
  expect(run(bytes, hoodlineUrl)).toEqual({ kind: "hold", reason: "article-canonical" });
  expect(run(bytes).kind).toBe("hold");
});
