import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const slug = "jamaica-celebrates-milestone-in-effort-to-bring-its-native-iguana-back-from-extinction/";
const canonical = "https://news.mongabay.com/short-article/" + slug;
const url = "https://news.mongabay.com/short-article/2026/12/" + slug;
const archivePath = process.env.DOBROVINKY_T506_MONGABAY_CAPTURE;
const earlierPath = process.env.DOBROVINKY_T506_MONGABAY_CONTROL_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical: responseUrl, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), responseUrl, route);
}

it.runIf(!!archivePath)("replays the complete dated Mongabay response with distinct author and editor roles", () => {
  const bytes = readFileSync(archivePath!);
  expect(sha256(bytes)).toBe("1178ae45aeea3e38a10a203f7f9e4fb928cd93385e559e878fdcc69d5efdb382");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", byline: "Naina Rao",
    headline: "Jamaica celebrates milestone in effort to bring its native iguana back from extinction",
    perex: expect.stringMatching(/^Once thought to be extinct/),
    publishedAt: Date.parse("2026-12-02T10:15:17Z"), figures: [],
    captions: [expect.stringMatching(/Robin Moore via Re:wild\.$/)],
  } });
  if (result.kind !== "whole") return;
  expect(result.original.paragraphs).toHaveLength(9);
  expect(sha256(JSON.stringify([result.original.perex, ...result.original.paragraphs])))
    .toBe("00bc0c91966c0a75912de3c430a674b9cc672a90d2ae3a6c3601637f9e7549e4");
  expect(result.original.paragraphs[0]).toMatch(/On Nov\. 14, .*released.*33 Jamaican rock iguanas/);
  expect(result.original.paragraphs.at(-1)).toMatch(/two-hour hike/);
});

describe.runIf(!!archivePath)("the fixed Mongabay response", () => {
  it.each([
    ["a conflicting canonical", `rel="canonical" href="${canonical}"`, 'rel="canonical" href="https://news.mongabay.com/short-article/other/"'],
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a different Open Graph route", `property="og:url" content="${url}"`, `property="og:url" content="${canonical}"`],
    ["an altered author", ">Naina Rao</a>", ">Shreya Dasgupta</a>"],
    ["a different filing date", "2026-12-02T10:15:17+00:00", "2026-11-14T10:15:17+00:00"],
    ["a changed release tally", "33 Jamaican rock iguanas", "13 Jamaican rock iguanas"],
    ["an altered final paragraph", "two-hour hike", "one-hour hike"],
    ["a continuation link", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["an unverified change outside reporting", "</body>", "<!-- changed snapshot --></body>"],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archivePath!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([canonical, url + "?page=2", url.replace("/2026/12/", "/2026/11/"), url.replace("news.mongabay.com", "example.org")])(
    "does not transfer the capture to %s",
    address => expect(run(readFileSync(archivePath!), address).kind).toBe("hold"),
  );
});

it.runIf(!!earlierPath)("holds swapped bytes even when another capture contains the same publisher reporting", () => {
  const bytes = readFileSync(earlierPath!);
  expect(sha256(bytes)).toBe("67d685202609fffc6193922109a7c0b6a6cff329234f60f799d9dcacdba60f24");
  expect(run(bytes).kind).toBe("hold");
});
