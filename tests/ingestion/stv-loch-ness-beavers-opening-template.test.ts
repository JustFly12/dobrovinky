import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://news.stv.tv/highlands-islands/beavers-return-to-waters-around-loch-ness-after-500-years-in-major-milestone";
const archive = process.env.DOBROVINKY_T506_STV_BEAVERS_CAPTURE_ROOT;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const capture = () => readFileSync(join(archive!, "beaversSTV.html"));

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact STV Loch Ness reporting archive", () => {
  it("preserves the full ordered prose, visible deck and private source captions", () => {
    const bytes = capture();
    expect(sha256(bytes)).toBe("eda17847022d1c95be2f6c3f2ee11c0a4ad4ceb95aefe69a94ecd5c6798d1bd8");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Iain Ramage",
      headline: "Beavers return to waters around Loch Ness after 500 years in 'major milestone'",
      perex: "A family of six has been released in the latest of a series of reintroductions in Scotland.",
      publishedAt: Date.parse("2026-11-07T10:27:54Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions } = result.original;
    expect(paragraphs).toHaveLength(21);
    expect(sha256(JSON.stringify(paragraphs))).toBe("713b6ee5cd949ba9b945f83a1119ace83cdb0c4c4af877d805fb6fd505619f56");
    expect(paragraphs[1]).toContain("a secluded spot near the loch");
    expect(paragraphs[7]).toContain("over the next three years");
    expect(paragraphs[11]).toContain("Some farmers and crofters");
    expect(paragraphs[14]).toContain("promised monitoring and mitigation where necessary");
    expect(captions).toEqual([
      "Beavers in the water near Loch Ness (Credit: STV News)",
      "Beavers introduced to Loch Ness",
      "Damage caused by beavers in the Spey area (Credit: STV News)",
      "Trees for Life chief Steve Micklewright (Credit: STV News)",
    ]);
  });

  it.each([
    ["a changed canonical", `rel=canonical href=${url}`, 'rel="canonical" href="https://news.stv.tv/highlands-islands/another-story"'],
    ["a conflicting author", "Iain Ramage", "Another Reporter"],
    ["conflicting dates", "2026-11-07T10:27:54+00:00", "2026-11-08T10:27:54+00:00"],
    ["a different release", "a secluded spot near the loch", "the middle of Loch Ness"],
    ["a removed speaker qualification", "The charities have promised monitoring and mitigation where necessary.", ""],
    ["a changed inline caption", "Damage caused by beavers in the Spey area", "Loch Ness flooding after the new release"],
    ["a different video description", "Beavers in the water near Loch Ness", "Another recording"],
    ["an appended report block", 'class="whatsapp-callout mobile-only"', 'class="unexpected-reporting"'],
    ["a pagination declaration", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a paywall", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = capture().toString("utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace(/beavers-return.+$/, "a-different-stv-story")])(
    "keeps the replay scoped away from %s", address => {
      expect(run(capture(), address).kind).toBe("hold");
    },
  );

  it("does not use the separately corroborating publisher's text as STV reporting", () => {
    expect(run(readFileSync(join(archive!, "beaversDiscover.html"))).kind).toBe("hold");
  });
});
