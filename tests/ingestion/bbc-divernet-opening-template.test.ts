import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const bbc = "https://www.bbc.com/news/articles/c8lyd9qlgzd3o";
const divernet = "https://divernet.com/world-dives/indian-ocean/maldives-first-confirmed-manta-ray-nursery-revealed/";
const bbcCapture = process.env.DOBROVINKY_T506_BBC_PANDA_CAPTURE;
const divernetCapture = process.env.DOBROVINKY_T506_DIVERNET_MANTA_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!bbcCapture)("the exact international BBC Shepreth report", () => {
  it("keeps all 19 reporting paragraphs, both reporters and four media captions privately", () => {
    const bytes = readFileSync(bbcCapture!);
    expect(sha256(bytes)).toBe("c673232880fcf7ecb69690bd4175df4a0af4e42a9004e146540cf4b482947551");
    const result = run(bytes, bbc);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: bbc, language: "en", headline: "Zoo plays Cupid as new red panda moves in",
      byline: "Honor Morgan, Helen Burchell", publishedAt: Date.parse("2026-12-05T06:23:20.070Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(19);
    expect(sha256(JSON.stringify(paragraphs))).toBe("8da4c65973c2df52bff65220e1022038c563876cdf1a1aa8c859c61406b535ed");
    expect(captions).toHaveLength(4);
    expect(sha256(JSON.stringify(captions))).toBe("47af671638d60d7555d9dafbe8f9b4a736b0f6d56706ca77129214f6fe518373");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs[2]).toContain("17 months old and has just come in from a zoo in Luxembourg");
    expect(paragraphs[2]).toContain("in the hope she will eventually mate with resident male red panda, Ago, aged eight");
    expect(paragraphs.at(-1)).toContain("more like colleagues than lovers");
    expect(captions[1]).toContain("Honor Morgan/BBC");
    expect(captions[2]).toContain("Shepreth Wildlife Park");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${bbc}"></head>`],
    ["an inconsistent date", 'dateTime="2026-12-05T06:23:20.070Z"', 'dateTime="2026-12-04T06:23:20.070Z"'],
    ["a changed second reporter", "Helen Burchell", "Other Reporter"],
    ["a changed video caption", "New red panda on the block moves in to find mate", "Other video caption"],
    ["a removed reporting block", '<div data-component="text-block"', '<div hidden data-component="text-block"'],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(bbcCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), bbc).kind).toBe("hold");
  });

  it.each([bbc.replace("bbc.com", "bbc.co.uk"), "https://www.bbc.com/news/articles/c6n90vqep2vvo", divernet])(
    "does not transfer the response to %s", address => expect(run(readFileSync(bbcCapture!), address).kind).toBe("hold"),
  );
});

describe.runIf(!!divernetCapture)("the exact Divernet manta nursery report", () => {
  it("keeps all 20 reporting blocks, the research partnership and seven credited private captions", () => {
    const bytes = readFileSync(divernetCapture!);
    expect(sha256(bytes)).toBe("ef6c7ac7ddb99155fe3d25803950aaa8bdc8ac1f9d29971d51f333f2cbb07c4f");
    const result = run(bytes, divernet);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: divernet, language: "en", headline: "Maldives’ first confirmed manta ray nursery revealed",
      byline: "Steve Weinman", publishedAt: Date.parse("2026-12-01T11:12:49Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(20);
    expect(sha256(JSON.stringify(paragraphs))).toBe("fe75450608cf93f2a0b7192ee6c14a16aa309a3a4159d14c9f87f96172c2d98c");
    expect(captions).toHaveLength(7);
    expect(sha256(JSON.stringify(captions))).toBe("3a21881b5ddf2ca3e21be9b88e5890171fff1519f34c8b05d1b84813944f2117");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs.some(text => text.includes("42 mantas in their first year of life"))).toBe(true);
    expect(paragraphs.some(text => text.includes("provided access to a research boat"))).toBe(true);
    expect(paragraphs.some(text => text.includes("momentum towards stronger protection"))).toBe(true);
    expect(paragraphs.at(-1)).toContain("The new study can be found in the Journal of Fish Biology.");
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${divernet}"></head>`],
    ["an inconsistent date", "<time>December 1, 2026</time>", "<time>December 2, 2026</time>"],
    ["a changed funding disclosure", "provided access to a research boat", "had no role in the research"],
    ["a changed paper reference", "10.1111/jfb.70747", "10.1000/unrelated"],
    ["a changed caption credit", "Manta Trust team (Marla Tomorug)", "Manta Trust team (Other Photographer)"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(divernetCapture!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to), divernet).kind).toBe("hold");
  });

  it.each([divernet + "?page=2", bbc])("does not transfer the response to %s", address => {
    expect(run(readFileSync(divernetCapture!), address).kind).toBe("hold");
  });
});
