import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.wallpaper.com/architecture/public-buildings/annenberg-wildlife-crossing-california";
const archivePath = process.env.DOBROVINKY_T506_WALLPAPER_CAPTURE;
const otherPath = process.env.DOBROVINKY_T506_WALLPAPER_CONTROL_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archivePath)("replays all nine reporting blocks and the rendered deck from the verified Wallpaper archive", () => {
  const bytes = readFileSync(archivePath!);
  expect(sha256(bytes)).toBe("f6767fd420bfba1e527a6499566af3bfd0b741242704ca423c73f38d279fd5c6");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", byline: "Anna Fixsen",
    headline: "The world's largest wildlife bridge just opened in California",
    perex: "The Annenberg Wildlife Crossing will provide a critical linkage for the region's animals – including the endangered mountain lion",
    publishedAt: Date.parse("2026-12-04T18:24:30Z"), figures: [], captions: [],
  } });
  if (result.kind !== "whole") return;
  expect(result.original.paragraphs).toHaveLength(9);
  expect(sha256(JSON.stringify(result.original.paragraphs))).toBe("860934dfed37a2dde48925d136786cda7a249e835c9ef069dd5d9e40ea177706");
  expect(result.original.paragraphs[7]).toMatch(/^Already, animals are beginning to use/);
  expect(result.original.paragraphs[8]).toMatch(/California governor Gavin Newsom said/);
  expect(result.original.paragraphs.join(" ")).not.toMatch(/Follow us|Image credit:|Wallpaper\* Newsletter|TOPICS/);
});

describe.runIf(!!archivePath)("the fixed Wallpaper archive scope", () => {
  const articleTitle = "The world's largest wildlife bridge just opened in California";
  const otherUrl = "https://www.wallpaper.com/architecture/public-buildings/another-crossing";
  it.each([
    ["a conflicting canonical", `rel="canonical" href="${url}"`, `rel="canonical" href="${otherUrl}"`],
    ["an extra canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["an altered title", articleTitle, "The wildlife bridge has yet to open"],
    ["an altered body marker", 'id="article-body"', 'id="story-body"'],
    ["a missing ending", "California governor Gavin Newsom said", ""],
    ["extra reporting within the newsletter", "Wallpaper* Newsletter", "New evidence on the wildlife crossing"],
    ["a competing date", "2026-12-04T18:24:30Z", "2026-12-03T18:24:30Z"],
    ["a continuation link", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["an unverified byte change", "</body>", "<!-- changed snapshot --></body>"],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archivePath!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([otherUrl, url + "?page=2", url.replace("www.wallpaper.com", "example.org")])(
    "does not transfer the audited response to %s",
    address => expect(run(readFileSync(archivePath!), address).kind).toBe("hold"),
  );
});

it.runIf(!!otherPath)("rejects an independently captured article assigned to the exact Wallpaper route", () => {
  expect(run(readFileSync(otherPath!)).kind).toBe("hold");
});

it("holds an unverified body with familiar-looking metadata at the scoped route", () => {
  const body = `<!doctype html><html lang="en"><head><link rel="canonical" href="${url}">
    <meta property="og:url" content="${url}"></head><body><article><h1>Another wildlife story</h1>
    <div id="article-body"><p>${"The publisher describes another completed bridge and the cooperation that made it possible. ".repeat(4)}
    </p><p>${"The field team confirmed the project milestone and continued monitoring the surrounding areas. ".repeat(4)}</p>
    </div></article></body></html>`;
  expect(run(body).kind).toBe("hold");
});
