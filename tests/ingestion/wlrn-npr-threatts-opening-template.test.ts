import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const slug = "black-travelers-on-route-66-werent-welcome-at-most-gas-stations-except-this-one";
const url = "https://www.wlrn.org/npr-breaking-news/2026-11-24/" + slug;
const canonical = "https://www.npr.org/2026/11/24/nx-s1-5928337/threatt-filling-station-oklahoma-route-66";
const archive = process.env.DOBROVINKY_T506_WLRN_THREATTS_CAPTURE_ROOT;
const wlrn = "reddit/hub-stories-late/route66.html";
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical: responseUrl, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), responseUrl, route);
}

describe.runIf(!!archive)("the exact WLRN presentation of NPR's Threatt report", () => {
  it("preserves the complete reporting boundary, separate NPR credits, and five private photo captions", () => {
    const bytes = readFileSync(join(archive!, wlrn));
    expect(sha256(bytes)).toBe("84214ab984e4a890329c76834c38f0b40df2ea7466140ddd20b9709971722e44");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Jennifer Vanasco",
      headline: "Black travelers on Route 66 weren't welcome at most gas stations — except this one",
      publishedAt: Date.parse("2026-11-24T05:00:00-05:00"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex, captions } = result.original;
    expect(paragraphs).toHaveLength(23);
    expect(sha256(JSON.stringify(paragraphs.slice(0, 21)))).toBe("0e230bbf5b627fa285954e91293ab79072d4d42fbfaea8389ff71bcef7ae8b2a");
    expect(sha256(JSON.stringify(paragraphs))).toBe("95212b8a5e508a3e3baaccd9090213480bd323faec3e7cec020ac82f88605c42");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs[1]).toContain("only known Black-owned and operated gas station");
    expect(paragraphs[9]).toBe("A century of welcome");
    expect(paragraphs[16]).toContain("the filling station has a restored exterior");
    expect(paragraphs[18]).toContain("Eventually, the family is planning to build");
    expect(paragraphs[21]).toContain("Broadcast and digital story edited by Steven Drummond");
    expect(paragraphs[22]).toBe("Copyright 2026 NPR");
    expect(captions).toHaveLength(5);
    expect(sha256(JSON.stringify(captions))).toBe("456ab08850680eaa58918edc2295ac15274285989ccfc4b550b962417d1ef3c6");
  });

  it.each([
    ["a different declared canonical", canonical, "https://www.npr.org/2026/11/24/another-story"],
    ["a second canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a changed publication witness", "2026-11-24T10:00:00Z", "2026-11-24T05:00:00Z"],
    ["a changed reporter", "Jennifer Vanasco", "Another Reporter"],
    ["a changed restoration claim", "the filling station has a restored exterior", "the visitor center has permanently reopened"],
    ["changed photo attribution", "Nick Oxford for NPR", "Photographer undisclosed"],
    ["a competing access block", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(join(archive!, wlrn), "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([canonical, url + "?page=2", url.replace("wlrn.org", "wcbe.org")])("does not transfer WLRN bytes to %s", address => {
    expect(run(readFileSync(join(archive!, wlrn)), address).kind).toBe("hold");
  });

  it("keeps the matched WCBE syndication held for its own cross-host canonical", () => {
    const localUrl = "https://www.wcbe.org/npr-news/2026-11-24/" + slug;
    const bytes = readFileSync(join(archive!, "additional/route66-sol/wcbe.html"));
    expect(sha256(bytes)).toBe("0fe5e993cee7c54ca896dc85c359aae36c5523ea853a36b098a4e271535dc850");
    expect(run(bytes, localUrl)).toMatchObject({ kind: "hold", reason: "article-canonical" });
    expect(run(bytes).kind).toBe("hold");
  });
});
