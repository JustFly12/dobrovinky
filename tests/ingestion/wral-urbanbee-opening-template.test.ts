import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.wral.com/news/ap/38f52-tiny-bee-hotels-open-a-hidden-world-of-city-pollinators-in-south-africa/";
const otherWral = "https://www.wral.com/news/ap/2a374-americans-gave-4-4b-on-givingtuesday-as-participation-rose-for-the-annual-day-of-nonprofit-support/";
const archive = process.env.DOBROVINKY_T506_WRAL_URBANBEE_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact WRAL/AP UrbanBEE report", () => {
  it("keeps all 29 reporting blocks and the project funding while omitting both publisher promotions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("01d07c8a0c929b0cab8f11a0587607f6164520d67007d27dc638d1b9d224b9bc");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "South African citizen scientists uncover hidden urban world with hotels for solitary bees",
      byline: "MICHELLE GUMEDE — Associated Press", publishedAt: Date.parse("2026-11-28T02:58:14Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(29);
    expect(sha256(JSON.stringify(paragraphs))).toBe("98525cdc4882f3da31dc47bd6da88a73ae3b48d9a95c91788ac0d5717a8b64f8");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs.some(text => text.includes("funded by the European Union-backed Biodiversa+ partnership"))).toBe(true);
    expect(paragraphs.some(text => text.startsWith("Preliminary results show"))).toBe(true);
    expect(paragraphs).toContain("Owning a hotel of her own");
    expect(paragraphs.at(-1)).toContain("The bees revealed to me how much life there is in the garden");
    expect(paragraphs).not.toContain("Other WRAL Top Stories");
    expect(paragraphs).not.toContain("___");
    expect(paragraphs.some(text => text.startsWith("AP Africa news:"))).toBe(false);
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another publication date", "2026-11-28T02:58:14Z", "2026-11-29T02:58:14Z"],
    ["wrong funding attribution", "funded by the European Union-backed Biodiversa+ partnership", "funded entirely by local residents"],
    ["a changed terminal paragraph", "The bees revealed to me how much life", "Other reporting statement"],
    ["reporting inside the promotion", "<p>Other WRAL Top Stories</p>", "<p>Other WRAL Top Stories</p><p>More reporting.</p>"],
    ["an inserted AP financial disclosure", "AP Africa news:", "Financial disclosure: AP Africa news:"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", otherWral])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
