import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.bedfordindependent.co.uk/pop-up-museum-showcases-bedford-childrens-overlooked-treasures/";
const related = "https://www.bedfordindependent.co.uk/whats-on-bedford-11-22-november-2026/";
const archive = process.env.DOBROVINKY_T506_BEDFORD_MUSEUM_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Bedford Independent pop-up report", () => {
  it("keeps all 29 reporting blocks and the four credited private photo captions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("4f94d3c9949a630018e263f2400eedf6265aa27ee3c9a07cf057529ca2cf3a9c");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "Pop-up museum showcases Bedford children’s ‘overlooked’ treasures",
      byline: "Erica Roffe, Bedford Clanger", publishedAt: Date.parse("2026-11-19T11:58:57Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(29);
    expect(sha256(JSON.stringify(paragraphs))).toBe("17a8a3bf55aedddaa12a76f225997f906b5f993f43ffbbcdb62f63ad8db7f98a");
    expect(captions).toHaveLength(4);
    expect(sha256(JSON.stringify(captions))).toBe("4ed404882acfbab8c4a9d50c449ebbffff9a4d56b03b6039060cb154e692e85b");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs).toContain("Mini manifesto");
    expect(paragraphs).toContain("Officially open");
    expect(paragraphs.some(text => text.includes("formally opened on Thursday, 12 November"))).toBe(true);
    expect(paragraphs.some(text => text.includes("All the objects in the museum are on loan"))).toBe(true);
    expect(paragraphs.at(-1)).toBe("Additional reporting by Janet Field, Bedford Radio");
    expect(captions[0]).toContain("Image Iain Armstrong. Image: Janet Field");
    expect(captions[3]).toContain("Image: Janet Field");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another publication date", "2026-11-19T11:58:57+00:00", "2026-11-20T11:58:57+00:00"],
    ["a changed opening date", "formally opened on Thursday, 12 November", "formally opened on Friday, 13 November"],
    ["a changed additional reporter", "Additional reporting by Janet Field", "Additional reporting by Another Reporter"],
    ["a changed photo credit", "Image: Andy Willsher", "Image: Another Photographer"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", related])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
