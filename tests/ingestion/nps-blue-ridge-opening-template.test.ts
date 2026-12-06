import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.nps.gov/blri/learn/news/blue-ridge-parkway-reopens-final-11-mile-stretch-closed-by-hurricane-helene.htm";
const archive = process.env.DOBROVINKY_T506_NPS_BLUE_RIDGE_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function replay(bytes: Buffer | string, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("bounded NPS Blue Ridge Parkway reopening release", () => {
  it("replays the five reporting blocks, the publisher deck and date without turning image alt into a caption", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("04303c957578054daec6a08fdd6d2c9784711b42e782cee31d9d254c2fde2581");
    const result = replay(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "National Park Service", figures: [], captions: [],
      headline: "Blue Ridge Parkway Reopens Final 11-Mile Stretch Closed by Hurricane Helene",
      perex: "Visitor access restored between milepost 344 at NC-80 and milepost 355 near Mount Mitchell State Park",
      publishedAt: Date.UTC(2026, 10, 21),
    } });
    if (result.kind !== "whole") return;
    const { paragraphs } = result.original;
    expect(paragraphs).toHaveLength(5);
    expect(sha256(JSON.stringify(paragraphs))).toBe("f6a80b78367f28e2c76dcf8d8774d29137613f228aa87ebdd422714506e6b5e6");
    expect(paragraphs[0]).toMatch(/milepost 344 at NC-80 to milepost 355/);
    expect(paragraphs[1]).toMatch(/more than 60 landslide sites.*including 12 within the final 11-mile stretch/);
    expect(paragraphs[2]).toMatch(/Superintendent Tracy Swartout/);
    expect(paragraphs[3]).toMatch(/ongoing construction activity.*possible single-lane closures/);
    expect(paragraphs[4]).toMatch(/seasonal weather.*temporary road or facility closures/i);
    expect(paragraphs.join(" ")).not.toMatch(/News Release Date|RSS Feed|Last updated|finalhelenesectionopen/);
  });

  it.each([
    ["a competing canonical", "</head>", '<link rel="canonical" href="https://www.nps.gov/blri/"></head>'],
    ["a competing social URL", `property="og:url" content="${url}"`, 'property="og:url" content="https://www.nps.gov/blri/"'],
    ["a changed publication date", "November 21, 2026", "November 23, 2026"],
    ["a competing deck", "Visitor access restored between milepost 344", "Visitor access suspended between milepost 344"],
    ["a changed repair count", "including 12 within the final", "including 17 within the final"],
    ["a fabricated caption", "</figure>", "<figcaption>Someone owns this photograph</figcaption></figure>"],
    ["a holder fragment that conceals reporting", "While access has been restored", "Subscribe to read the rest. While access has been restored"],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, before, after) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(before)).toBe(true);
    expect(replay(raw.replace(before, after)).kind).toBe("hold");
  });

  it("preserves the general paywall gate", () => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes("</body>")).toBe(true);
    expect(replay(raw.replace("</body>", '<div class="paywall">Subscribe to read the rest</div></body>')))
      .toEqual({ kind: "hold", reason: "paywall" });
  });

  it.each([url + "?page=2", url.replace("/blri/", "/grsm/")])("does not apply this archive to another address %s", address => {
    expect(replay(readFileSync(archive!), address).kind).toBe("hold");
  });
});
