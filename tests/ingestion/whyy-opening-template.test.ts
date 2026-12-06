import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://whyy.org/articles/microplastics-treatment-technology-atlantic-city-new-jersey-princeton-alumni/";
const folder = process.env.DOBROVINKY_T506_WHYY_CAPTURE;
const archive = folder && readFileSync(folder);
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

function mutate(from: string, to: string) {
  const raw = archive!.toString("utf8");
  expect(raw).toContain(from);
  return raw.replace(from, to);
}

it.runIf(!!archive)("replays the verified WHYY archive with complete reporting and both captions", () => {
  expect(sha256(archive!)).toBe("5e5ebe0a96fafd9995396e241f714f55923e1884908e741568b280a0c4fc0b82");
  const result = run(archive!);
  expect(result).toMatchObject({ kind: "whole", original: {
    headline: "Princeton University alumni use new technology to treat microplastics at Atlantic City wastewater plant",
    sourceUrl: url, language: "en", byline: "Zoë Read", publishedAt: Date.parse("2026-10-25T09:30:54Z"),
    figures: [],
  } });
  if (result.kind !== "whole") return;
  const { paragraphs, captions, perex } = result.original;
  expect(perex).toBe("The new technology aims to prevent microplastics from entering the Atlantic Ocean.");
  expect(paragraphs).toHaveLength(17);
  expect(paragraphs[0]).toMatch(/^The Atlantic County Utilities Authority is taking a novel approach/);
  expect(paragraphs[9]).toMatch(/^“We’re discharging to the ocean\./);
  expect(paragraphs[10]).toMatch(/^Microplastics and nanoplastics are often invisible/);
  expect(paragraphs[12]).toMatch(/98%.*lab environment.*no data for the commercial system/);
  expect(paragraphs[16]).toMatch(/^Liu and Banks have launched a similar system/);
  expect(sha256(paragraphs.join("\n"))).toBe("e13f7fa95e3f999a0bcff4222bf7b67f4cffb8ed939d05a29dd3e27dcd115e1f");
  expect(captions).toHaveLength(2);
  expect(captions.every(caption => caption.endsWith("(Courtesy PolyGone Systems)"))).toBe(true);
  expect(sha256(captions[0])).toBe("6a0fb91fced23821a86bb19338b9a3e7b56b426a79d636d04987b4988bf752a6");
  expect(sha256([...paragraphs.slice(0, 6), captions[1], ...paragraphs.slice(6)].join("\n")))
    .toBe("f37c073a87a2f8789a6895846b5ef1e249bb3ef99e980cc3c70fbf57e4971efa");
});

describe.runIf(!!archive)("the saved WHYY exception", () => {
  it.each([
    ["a different canonical", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://whyy.org/articles/another-story/"'],
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a conflicting Open Graph URL", `property="og:url" content="${url}"`, 'property="og:url" content="https://whyy.org/articles/another-story/"'],
    ["an HTTP identity to a different host", String.raw`"url":"http:\/\/whyy.org\/`, String.raw`"url":"http:\/\/example.org\/`],
    ["a different continuation", `rel="next" href="${url}page/2"`, `rel="next" href="${url}page/3"`],
    ["a second continuation", "</head>", `<link rel="next" href="${url}page/3"></head>`],
    ["an unexplained removed continuation", `<link rel="next" href="${url}page/2" />`, ""],
    ["a proprietary access notice", '<div class="detail-content">', '<div class="detail-content"><p>Subscribe to continue reading</p>'],
    ["a hidden passage", "<p>Microplastics and nanoplastics", "<p hidden>Microplastics and nanoplastics"],
    ["a changed plant-performance claim", "There’s no data for the commercial system", "The commercial system also achieved 98%"],
    ["truncated final reporting", "<p>Liu and Banks have launched a similar system", "<p hidden>Liu and Banks have launched a similar system"],
    ["additional content in omitted advertising", '<div class="block block--doubleclick side-ad"', '<p>Additional reporting.</p><div class="block block--doubleclick side-ad"'],
    ["an altered photo credit", "(Courtesy PolyGone Systems)", "(Courtesy Another Company)"],
    ["an unexplained HTML change", "</body>", "<!-- Changed archival response. --></body>"],
  ])("holds on %s", (_, from, to) => {
    expect(run(mutate(from, to)).kind).toBe("hold");
  });

  it.each([url + "page/2", url + "?preview=true", url.replace("whyy.org", "example.org")])(
    "does not grant completeness to the archived response at %s",
    address => expect(run(archive!, address).kind).toBe("hold"),
  );
});
