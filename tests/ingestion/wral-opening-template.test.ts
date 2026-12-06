import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.wral.com/news/ap/0a1a3-in-cincinnati-community-orchards-grow-not-just-food-but-connection-between-neighbors-and-nature/";
const apUrl = "https://apnews.com/article/climate-orchards-community-garden-apples-0a1a3e165847d3414f7b7a8b4836f039";
const archive = process.env.DOBROVINKY_T506_WRAL_CAPTURE;
const control = process.env.DOBROVINKY_T506_WRAL_CONTROL_CAPTURE;
const headline = "In Cincinnati, community orchards grow not just food, but connection between neighbors and nature";
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archive)("keeps every AP reporting block and the independence disclosure while discarding the promotion", () => {
  const bytes = readFileSync(archive!);
  expect(sha256(bytes)).toBe("29872cdf1069f3b54d7aa2db5485e2e4508d3b7f87c89f6da3c754d2baea887b");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "en", headline, byline: "JOSHUA A. BICKEL — Associated Press",
    publishedAt: Date.parse("2026-11-25T14:03:11Z"), figures: [], captions: [],
  } });
  if (result.kind !== "whole") return;
  const { paragraphs, perex } = result.original;
  expect(paragraphs).toHaveLength(36);
  expect(sha256(JSON.stringify(paragraphs))).toBe("ddc90226555911154d29534635ca51e6228b015f35db9800e74615e6aa19cfa5");
  expect(perex).toBe(paragraphs[0]);
  expect(paragraphs).toContain("Mitigating climate impacts");
  expect(paragraphs).toContain("Inspiring change in the food system");
  expect(paragraphs).not.toContain("Other WRAL Top Stories");
  expect(paragraphs).not.toContain("___");
  expect(paragraphs.some(text => text.startsWith("Follow Joshua A. Bickel"))).toBe(false);
  expect(paragraphs.at(-2)).toContain("At the end of the day, we get apples");
  expect(paragraphs.at(-1)).toMatch(/financial support from multiple private foundations\. AP is solely responsible for all content\./);
});

describe.runIf(!!archive)("the bounded WRAL response", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["an altered funding statement", "AP is solely responsible for all content", "The private foundations control the coverage"],
    ["a hidden funding statement", "<p>The Associated Press’ climate", "<p hidden>The Associated Press’ climate"],
    ["reporting inside the promotion", "<p>Other WRAL Top Stories</p>", "<p>Other WRAL Top Stories</p><p>More reporting about the orchards.</p>"],
    ["a missing reporting heading", "<h2>Mitigating climate impacts</h2>", ""],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("0a1a3", "0a1a4"), apUrl])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});

it.runIf(!!control)("holds independent corroboration when assigned to the WRAL article URL", () => {
  const bytes = readFileSync(control!);
  expect(sha256(bytes)).toBe("ee23713893c01b8abc70e7649aba8b5a1c96fa2e81532b684c8313202ef2c269");
  expect(run(bytes).kind).toBe("hold");
});
