import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.wjhg.com/2026/12/03/florida-program-provides-free-eye-exams-glasses-eligible-students/";
const archive = process.env.DOBROVINKY_T506_WJHG_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact WJHG school vision report", () => {
  it("keeps all nine reported paragraphs, the source summary and the private video caption", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("3ee982d0b3aab885b1fd59a3469fe06372e021fec8012533d1e5897d8b890cc6");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "Florida program provides free eye exams and glasses to eligible students",
      byline: "Shaun Breaux", publishedAt: Date.parse("2026-12-03T23:43:14.667Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(9);
    expect(sha256(JSON.stringify(paragraphs))).toBe("abbe4c450d60886f63774b1bb7c73040535958e846a2c0761004c47120408aba");
    expect(paragraphs[4]).toContain("According to the American Optometric Association");
    expect(paragraphs[4]).toContain("Shuart also says about 60%");
    expect(paragraphs[8]).toContain("There is a qualification process");
    expect(perex).toMatch(/Optometrist Whitney Shuart said\.$/);
    expect(captions).toEqual(['"It’s important to get those kiddos checked out just to make sure that they’re learning, and they’re in an environment where they can thrive."']);
    expect(paragraphs.join(" ")).not.toMatch(/copyright|news tip|news app|follow WJHG/i);
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another publication date", "2026-12-03T23:43:14.667Z", "2026-12-04T23:43:14.667Z"],
    ["another byline", "Shaun Breaux", "Another Reporter"],
    ["a missing qualification", "There is a qualification process", "Everyone qualifies"],
    ["another rights footer", "Copyright 2026 WJHG", "Copyright 2026 Another Station"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("eligible-students", "another-story")])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
