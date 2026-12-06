import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const slug = "bhutan-wins-1-3m-earthshot-prize-for-maintaining-70-forest-cover/";
const canonical = "https://news.mongabay.com/short-article/" + slug;
const url = "https://news.mongabay.com/short-article/2026/11/" + slug;
const archive = process.env.DOBROVINKY_T506_MONGABAY_BHUTAN_CAPTURE_DIR;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical: responseUrl, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), responseUrl, route);
}

describe.runIf(!!archive)("the verified dated Mongabay Bhutan Earthshot responses", () => {
  it.each([
    ["bhutan.html", "1bd8e464840985aed8278a1945ea3ad470fe160b8565ad72b24c7168305e4e2f"],
    ["bhutan-sol-dated.html", "f5384c9d4341f5ee6cd52ff0b22ed5c9aac53f21c9b90610c56744ecc70bd912"],
  ])("retains the complete ordered current publisher report in %s", (file, digest) => {
    const bytes = readFileSync(join(archive!, file));
    expect(sha256(bytes)).toBe(digest);
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Naina Rao",
      headline: "Bhutan wins $1.3m Earthshot Prize for maintaining 70% forest cover",
      publishedAt: Date.parse("2026-11-18T16:38:06Z"), figures: [],
      captions: [expect.stringMatching(/Image by Baron Reznik via Flickr \(CC BY-NC-SA 2.0\)\.$/)],
    } });
    if (result.kind !== "whole") return;
    const { perex, paragraphs, captions } = result.original;
    expect(paragraphs).toHaveLength(6);
    expect(sha256(JSON.stringify([perex, ...paragraphs, ...(captions ?? [])])))
      .toBe("3ad8c1d2d2ccd520e159f1ee601f281980a0a283f4dd15057a57def70189053e");
    expect(perex).toMatch(/receiving 1 million pounds/);
    expect(paragraphs[0]).toMatch(/nearly 70% forest cover.*constitutional requirement of at least 60%/);
    expect(paragraphs[2]).toMatch(/to restore 50,000 hectares .* by 2030/);
    expect(paragraphs[2]).toContain("The initiative aims to sequester");
    expect(paragraphs.at(-1)).toContain("Jio World Convention Centre in Mumbai");
  });

  it.each([
    ["a competing identity", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a contradictory source", `rel="canonical" href="${canonical}"`, 'rel="canonical" href="https://news.mongabay.com/short-article/other/"'],
    ["a duplicated declared address", `property="og:url" content="${url}"`, `property="og:url" content="${canonical}"`],
    ["a changed byline", ">Naina Rao</a>", ">Shreya Dasgupta</a>"],
    ["a changed publication date", "2026-11-18T16:38:06+00:00", "2026-11-17T16:38:06+00:00"],
    ["another conservation floor", "requirement of at least 60%", "requirement of at least 40%"],
    ["a changed reported goal", "to restore 50,000 hectares", "has restored 50,000 hectares"],
    ["a removed private credit", "Image by Baron Reznik", "Image uncredited"],
    ["an extra navigation target", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a competing access block", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(join(archive!, "bhutan.html"), "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([canonical, url + "?page=2", url.replace("/2026/11/", "/2026/12/"), url.replace("70-forest-cover", "80-forest-cover")])(
    "does not transfer the capture to %s",
    address => expect(run(readFileSync(join(archive!, "bhutan.html")), address).kind).toBe("hold"),
  );
});

const iguana = process.env.DOBROVINKY_T506_MONGABAY_CAPTURE;
it.runIf(!!archive && !!iguana)("keeps the approved Jamaica and Bhutan archive bytes tied to their own routes", () => {
  const iguanaUrl = "https://news.mongabay.com/short-article/2026/12/jamaica-celebrates-milestone-in-effort-to-bring-its-native-iguana-back-from-extinction/";
  expect(run(readFileSync(iguana!)).kind).toBe("hold");
  expect(run(readFileSync(join(archive!, "bhutan.html")), iguanaUrl).kind).toBe("hold");
});
