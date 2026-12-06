import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://nit.com.au/26-11-2026/27726/kurrama-and-pinikura-dictionaries-a-major-step-in-revitalising-languages";
const archive = process.env.DOBROVINKY_T506_NIT_KURRAMA_PINIKURA_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact National Indigenous Times dictionaries report", () => {
  it("keeps all reporting about the AGM release, member access and ongoing revisions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("0eb6332db1f907244a885553c0681ced6ce6823a2e4547921bfeecc2f3946158");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Giovanni Torre",
      headline: "Kurrama and Pinikura dictionaries a major step in revitalising languages",
      publishedAt: Date.parse("2026-11-26T04:00:00+08:00"), figures: [],
      captions: ["Image: PKKP Aboriginal Corporation."],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(16);
    expect(sha256(JSON.stringify(paragraphs))).toBe("87eb2b334a8eab50b3d645813eddade399e8aec6ddb9bc258d2747f7e086f198");
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toContain("annual general meeting in Karratha");
    expect(paragraphs[1]).toContain("two separate but related language groups");
    expect(paragraphs[5]).toContain("historical sources and present-day language speakers");
    expect(paragraphs[12]).toContain("share them with members at the AGM at this stage of their development");
    expect(paragraphs[13]).toContain("lots more to add and revise in future");
    expect(paragraphs[15]).toContain("community training, language recording and language resource creation");
  });

  it.each([
    ["a changed locale", 'content="en_GB"', 'content="es_ES"'],
    ["a changed author", 'name="author" content="Giovanni Torre"', 'name="author" content="Another Author"'],
    ["a changed dated record", "2026-11-26T04:00:00+08:00", "2026-11-26T04:00:00Z"],
    ["ambiguous canonical identity", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a changed distribution claim", "share them with members at the AGM", "sell them to the general public"],
    ["a changed closing paragraph", "community training, language recording", "community training alone"],
    ["a changed image credit", "Image: PKKP Aboriginal Corporation.", "Image: no credit"],
    ["a competing access gate", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("revitalising-languages", "public-release")])("does not replay the report at %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
