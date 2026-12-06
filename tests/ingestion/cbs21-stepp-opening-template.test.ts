import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const slug = "teen-honored-by-american-red-cross-after-performing-life-saving-cpr-on-his-father";
const url = "https://local21news.com/news/local/" + slug;
const archive = process.env.DOBROVINKY_T506_CBS21_STEPP_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact CBS21 Stepp award archive", () => {
  it("preserves the separate event and filing dates, complete interviews, and all distinct gallery captions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("c614caf5de1bc4e54ae4fc235ab2ff904f1b30ebcd2e5bbd9cfc8deab1bc36de");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Isaac Embry",
      headline: "Teen honored by American Red Cross after performing life-saving CPR on his father",
      publishedAt: Date.parse("2026-03-31T22:09:14.000-04:00"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex, captions } = result.original;
    expect(paragraphs).toHaveLength(8);
    expect(sha256(JSON.stringify(paragraphs))).toBe("30d36e3165048b0a38955fe41e3b95dfea718512419d27044367d144e4fa4bf1");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs[0]).toMatch(/^DAUPHIN COUNTY, Pa\. \(WHP\)/);
    expect(paragraphs[2]).toContain("on his father in November 2025");
    expect(paragraphs[6]).toContain("Certificate of Extraordinary Personal Action");
    expect(paragraphs[6]).toContain("according to CEO Jorge Martinez");
    expect(captions).toHaveLength(4);
    expect(sha256(JSON.stringify(captions))).toBe("30e30c1433a783b9ca91c6f941bddd74071006ed9042c0877d554b1f3c50ae69");
    expect(captions?.[1]).toContain("at Dauphin County Tech. on March 31, 2026");
    expect(paragraphs.join(" ")).not.toMatch(/VIEW ALL PHOTOS|Share story|Trending/);
  });

  it.each([
    ["a contradictory source", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://local21news.com/news/local/other"'],
    ["a conflicting second canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a changed byline", "Isaac Embry", "Another Reporter"],
    ["changed offset-bearing date", "2026-03-31T22:09:14.000-04:00", "2026-03-31T22:09:14.000Z"],
    ["a changed calendar date", "2026-03-31 22:09", "2026-04-01 22:09"],
    ["a changed rescue date", "on his father in November 2025", "on his father in November 2026"],
    ["a changed caption", "Rep. Dave Madsen, CEO Jorge Martinez", "an uncredited group"],
    ["a competing access block", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
    ["an extra navigation target", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["an extra story panel", 'data-story-text="true">', 'data-story-text="true"><div><p>More reporting.</p></div>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("/local/", "/local/gallery/") + "?photo=1", url.replace("on-his-father", "on-his-brother")])(
    "does not transfer the capture to %s",
    address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});
