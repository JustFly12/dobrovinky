import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://ktla.com/news/california/more-than-100-baby-sea-turtles-released-into-southern-california-waters-after-rare-nesting-event/";
const aol = "https://www.aol.com/articles/more-100-baby-sea-turtles-200217000.html";
const archive = process.env.DOBROVINKY_T506_KTLA_OLIVE_RIDLEY_CAPTURE_ROOT;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const capture = () => readFileSync(join(archive!, "ktla.html"));

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact KTLA Orange County olive ridley archive", () => {
  it("preserves all reporting, the three visible list items, and both credited private captions", () => {
    const bytes = capture();
    expect(sha256(bytes)).toBe("da2667d193eee49d7fc5fb180a990a7f6b2ca55a18b73508d9dfded29059c0cb");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Lily Dallow", figures: [],
      headline: "More than 100 baby sea turtles released into Southern California waters after rare nesting event",
      publishedAt: Date.parse("2026-12-02T12:02:17-08:00"),
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex, captions } = result.original;
    expect(paragraphs).toHaveLength(17);
    expect(sha256(JSON.stringify(paragraphs))).toBe("4d0f061b3f41e936ed8e09bf412e3a901fcb6ee1d3a4e3d4b84f3fff814a174c");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs[1]).toContain("103 olive ridley sea turtle hatchlings");
    expect(paragraphs[2]).toContain("a nighttime release in Huntington Beach on Nov. 15");
    expect(paragraphs[3]).toContain("near their original nesting sites in Huntington Beach and Seal Beach");
    expect(paragraphs[6]).toContain("could eventually return");
    expect(paragraphs.slice(11, 14)).toEqual([
      "Avoiding shining bright lights on beaches after dusk.",
      "Removing trash and beach equipment when leaving the beach.",
      "Using designated dog beaches and keeping dogs leashed or off beaches during nesting season.",
    ]);
    const caption = "Olive ridley sea turtle hatchlings are seen during a nighttime release in Huntington Beach, California. November 2026. (Aquarium of the Pacific via U.S. Fish and Wildlife Service)";
    expect(captions).toEqual([caption, caption]);
  });

  it.each([
    ["a changed canonical", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://ktla.com/news/california/a-different-story/"'],
    ["a changed author", "Lily Dallow", "Another Reporter"],
    ["a changed timestamp", "2026-12-02T12:02:17-08:00", "2026-12-02T12:46:00-08:00"],
    ["a changed release", "103 olive ridley sea turtle hatchlings", "103 Kemp’s ridley sea turtle hatchlings"],
    ["an omitted list item", "<li>Avoiding shining bright lights on beaches after dusk.</li>", ""],
    ["a changed caption credit", "Aquarium of the Pacific via U.S. Fish and Wildlife Service", "U.S. Fish and Wildlife Service"],
    ["extra content in the correction module", '<div class="article-content-cta-group">', '<div class="article-content-cta-group"><p>Subsequent release data is disputed.</p>'],
    ["a pagination declaration", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a paywall", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = capture().toString("utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace(/more-than-100.+$/, "a-different-ktla-story/"), aol])(
    "does not transfer KTLA bytes to %s", address => {
      expect(run(capture(), address).kind).toBe("hold");
    },
  );

  it("retains AOL's independent cross-host canonical hold for its syndication", () => {
    const bytes = readFileSync(join(archive!, "aol.html"));
    expect(sha256(bytes)).toBe("55d7e2d2c502f1444e97f3114c248f35d608d0deab68bb94da297bf86a57c3da");
    expect(run(bytes, aol)).toMatchObject({ kind: "hold", reason: "article-canonical" });
    expect(run(bytes).kind).toBe("hold");
  });
});
