import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.ap.org/news-highlights/spotlights/2026/a-generic-hiv-prevention-drug-arrives-in-zambia/";
const wire = "https://apnews.com/article/generic-lenacapavir-gilead-who-prep-hiv-c3537796e84c54d60179eba3c56561e6";
const archive = process.env.DOBROVINKY_T506_AP_ZAMBIA_ROLLOUT_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact AP Zambia shipment report", () => {
  it("keeps ten reporting paragraphs, the independence disclosure and the private photo credit", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("0deca3e1473e851817dae4cb42ee334b7c0a743d45049990bba9a2141d81f606");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "A generic HIV prevention drug arrives in Zambia",
      byline: "Laura Ungar, The Associated Press", publishedAt: Date.parse("2026-11-25T15:34:18Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(11);
    expect(sha256(JSON.stringify(paragraphs))).toBe("bfa31adad749c11e6643ae5ff9848f7db5f3e9b15574b6a0b1cea65e83789dd8");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs[0]).toContain("arrived on Wednesday in Zambia");
    expect(paragraphs[0]).toContain("additional deliveries are expected in Uganda");
    expect(paragraphs[1]).toContain("expected to cost $40 a year per person");
    expect(paragraphs[3]).toContain("After going through a clearance process in Zambia");
    expect(paragraphs[4]).toContain("considered “tentative,”");
    expect(paragraphs[10]).toContain("AP is solely responsible for all content");
    expect(captions).toHaveLength(1);
    expect(captions[0]).toContain("western Uganda, Aug. 21, 2026. (AP Photo/Hajarah Nalwadda)");
    expect(paragraphs).not.toContain("___");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another legacy host", String.raw`http:\/\/www.ap.org`, String.raw`http:\/\/wire.invalid.example`],
    ["another publication date", "2026-11-25T15:34:18+00:00", "2026-11-26T15:34:18+00:00"],
    ["another metadata account", "Dominic Hurry", "Another Editor"],
    ["another reporting byline", "Laura Ungar", "Another Reporter"],
    ["another price unit", "$40 a year per person", "$40 per package"],
    ["a removed independence notice", "AP is solely responsible for all content", "The funder controls the content"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("arrives-in-zambia", "arrives-in-uganda"), wire])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
