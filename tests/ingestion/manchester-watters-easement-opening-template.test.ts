import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://themanchestermirror.com/2026/10/26/manchester-township-family-permanently-protects-wetlands-on-their-property/";
const archive = process.env.DOBROVINKY_T506_MANCHESTER_WATTERS_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the Manchester Mirror Watters easement archive", () => {
  it("keeps all reporting, separates the purchased easement from family plans, and retains private photo credits", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("b196e5008a4839f9535bd098a8a2c5e871c628b01bc3d4e3a805faab108bbb02");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Sara Swanson",
      headline: "Manchester Township family permanently protects wetlands on their property",
      publishedAt: Date.parse("2026-10-26T12:49:17+00:00"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex, captions } = result.original;
    expect(paragraphs).toHaveLength(13);
    expect(sha256(JSON.stringify(paragraphs))).toBe("d9ddfbebecc4754c2c2b5ecbbf1c3076388b3293cb5f911342316161766cd218");
    expect(captions).toHaveLength(7);
    expect(sha256(JSON.stringify(captions))).toBe("f861164948fc035fe4460d4167b525435b89546951e31d611231cf7a28e5e103");
    expect(captions?.every(label => label.endsWith("Photo courtesy of Legacy Land Conservancy."))).toBe(true);
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toContain("28.5 acres of wetlands and forest in Norvell Township");
    expect(perex).toContain("Brian and Lisa Waters");
    expect(perex).toContain("permanent protection of privately owned land");
    expect(paragraphs[1]).toContain("The Watters project");
    expect(paragraphs[11]).toContain("purchase and protect the Waters’ conservation easement was $150,000");
    expect(paragraphs[11]).toContain("Carls Foundation");
    expect(paragraphs[12]).toContain("have plans to purchase and conserve more wetland and farmland");
    expect(paragraphs.join(" ")).not.toMatch(/Become a Patron|Print This Page|Share this:/);
  });

  it.each([
    ["changed source-date metadata", "2026-10-26T12:49:17+00:00", "2026-10-27T12:49:17+00:00"],
    ["changed byline", "by Sara Swanson", "by Another Author"],
    ["changed financial claims", "$150,000", "$500,000"],
    ["changed future plans", "have plans to purchase", "have already purchased"],
    ["removed event photo attribution", "Photo courtesy of Legacy Land Conservancy.", "No credit."],
    ["extra article identity", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a pagination link", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a competing access block", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
  ])("holds for %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("wetlands-on-their-property", "a-different-property")])("does not replay the exact response at %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
