import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.bbc.co.uk/news/articles/cxq6e769dngdo";
const botanistUrl = "https://www.bbc.co.uk/news/articles/c6vg2vw4mee9o";
const archive = process.env.DOBROVINKY_T506_BBC_HIGHLANDS_CAPTURE;
const botanist = process.env.DOBROVINKY_T506_BBC_BOTANIST_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function replay(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("bounded BBC Dalnacardoch restoration report", () => {
  it("replays the twelve reporting blocks, source date and author with the credited private caption", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("61b275040a41ecb4da7f4d60a2ae11174c420a9b645b8287c9d7f3c8a78791d0");
    const result = replay(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Jake Wallace", figures: [],
      headline: "Progress made in 100-year restoration project",
      perex: "A wildlife charity says it is already seeing signs of nature recovering just three years into a 100-year project to restore part of the Scottish Highlands.",
      publishedAt: Date.parse("2026-11-23T06:10:42.523Z"),
      captions: ["Durrell said they are creating the conditions for nature to recover in its own time (Image source, Durrell Wildlife Conservation Trust)"],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions } = result.original;
    expect(paragraphs).toHaveLength(12);
    expect(sha256(JSON.stringify(paragraphs))).toBe("584d54a5833d487dcf346f0ef56d3f8b5793f7cbc782d582e3c033f6dc2aabb4");
    expect(sha256(JSON.stringify(captions))).toBe("7dcbde39be6a96a59bb06948fa5937c0a506fe36e1cc48f2f7f33a30b605fe70");
    expect(paragraphs[2]).toMatch(/restored 365 hectares.*2,200 hectares for future work/);
    expect(paragraphs[4]).toMatch(/in 2023 under a 100-year lease/);
    expect(paragraphs[8]).toMatch(/Surveys carried out in 2025 and 2026 recorded 17,828 young trees growing naturally/);
    expect(paragraphs[10]).toMatch(/Wildlife surveys have recorded more than 1,000 species so far/);
    expect(paragraphs[11]).toMatch(/Plans for the coming years include restoring parts of the River Edendon Water/);
    expect(paragraphs.join(" ")).not.toMatch(/More news stories for Jersey|Follow BBC Jersey|Related topics|More on this story/);
  });

  it.each([
    ["a different canonical", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://www.bbc.co.uk/news/"'],
    ["a different article timestamp", "2026-11-23T06:10:42.523Z", "2026-11-24T06:10:42.523Z"],
    ["a disputed byline", "Jake Wallace", "Another Reporter"],
    ["a different tree count", "17,828 young trees", "18,700 young trees"],
    ["a changed credited caption", "Durrell said they are creating the conditions", "A different organization is creating the conditions"],
    ["a substituted credit", "Image source, </span>Durrell Wildlife Conservation Trust", "Image source, </span>Someone else"],
    ["unavailable publisher state", "window.__INITIAL_DATA__=", "window.__UNAVAILABLE__="],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a subscriber gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
  ])("holds with %s", (_, before, after) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(before)).toBe(true);
    expect(replay(raw.replace(before, after)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("bbc.co.uk", "bbc.com"), botanistUrl])("holds this capture at %s", address => {
    expect(replay(readFileSync(archive!), address).kind).toBe("hold");
  });
});

it.runIf(!!archive && !!botanist)("keeps both BBC articles scoped to their respective archives", () => {
  const highlandsBytes = readFileSync(archive!);
  const botanistBytes = readFileSync(botanist!);
  expect(replay(highlandsBytes).kind).toBe("whole");
  expect(replay(botanistBytes, botanistUrl).kind).toBe("whole");
  expect(replay(highlandsBytes, botanistUrl).kind).toBe("hold");
  expect(replay(botanistBytes).kind).toBe("hold");
});
