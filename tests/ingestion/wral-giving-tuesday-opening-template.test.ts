import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.wral.com/news/ap/2a374-americans-gave-4-4b-on-givingtuesday-as-participation-rose-for-the-annual-day-of-nonprofit-support/";
const archive = process.env.DOBROVINKY_T506_WRAL_GIVING_TUESDAY_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the bounded WRAL GivingTuesday archive", () => {
  it("keeps all reporting in order with the AP disclosure and no publisher art", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("694cae270e3682dcd20172fb8c4e9551f776f462f811c83e0e57b054e914e0d6");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en",
      headline: "Americans gave $4.4B on GivingTuesday as participation rose for the annual day of nonprofit support",
      byline: "JAMES POLLARD — Associated Press",
      publishedAt: Date.parse("2026-12-02T22:08:14Z"), figures: [], captions: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(18);
    expect(sha256(JSON.stringify(paragraphs))).toBe("e696516a1147b1ce6c83b92ff4f5ef373bea0aa06d7951e9df093defe85d8dc1");
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toContain("according to estimates from the nonprofit GivingTuesday");
    expect(paragraphs[1]).toContain("Almost 20 million people made financial contributions");
    expect(paragraphs[12]).toContain("Dream Youth Clinic reached about one-fifth");
    expect(paragraphs.at(-2)).toContain("It's a really kind of perplexing world");
    expect(paragraphs.at(-1)).toMatch(/Lilly Endowment Inc\. The AP is solely responsible for this content\./);
    expect(paragraphs).not.toContain("Other WRAL Top Stories");
    expect(paragraphs).not.toContain("___");
  });

  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a competing publication date", "</head>", '<meta property="article:published_time" content="2026-12-01T22:08:14Z"></head>'],
    ["an altered disclosure", "The AP is solely responsible for this content", "Lilly reviewed the story"],
    ["a hidden report paragraph", "<p>Some nonprofits", "<p hidden>Some nonprofits"],
    ["reporting inside the promotion", "<p>Other WRAL Top Stories</p>", "<p>Other WRAL Top Stories</p><p>More reporting.</p>"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("2a374", "2a375"), "https://apnews.com/article/2a3748e1b91d1cc5fe9ca9e2beb40435"])(
    "does not transfer the response to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});
