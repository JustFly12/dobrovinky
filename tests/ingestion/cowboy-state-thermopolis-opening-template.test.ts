import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://cowboystatedaily.com/2026/11/22/thermopolis-boy-does-12-random-acts-of-community-kindness-for-his-12th-birthday/";
const archive = process.env.DOBROVINKY_T506_COWBOY_STATE_THERMOPOLIS_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Cowboy State Daily Thermopolis report", () => {
  it("keeps all reporting and private media captions with the published, separately recorded filing time", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("add06595def569b933112ae159354299aa1157e88e48a659863f8a452174b080");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: "Jackie Dorothy",
      headline: "Thermopolis Boy Spends His 12th Birthday Money Doing 12 Random Acts Of Kindness",
      publishedAt: Date.parse("2026-11-22T14:11:00-07:00"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { perex, paragraphs, captions } = result.original;
    expect(perex).toMatch(/^A Thermopolis boy decided to use the \$100/);
    expect(paragraphs).toHaveLength(38);
    expect(sha256(JSON.stringify(paragraphs))).toBe("a3c1daf2a334dfd099aacfb2a67440524b3e4b66567242b7051c6943eba26e37");
    expect(captions).toHaveLength(6);
    expect(sha256(JSON.stringify(captions))).toBe("db7dc5d2eb4c1125c72741e0475df778af6826c8bf7ef4573e071b7a45980f1e");
    expect([paragraphs[10], paragraphs[19], paragraphs[31]]).toEqual(["The Random Acts", "Weeding At Town Hall", "Paying Forward"]);
    expect(paragraphs[13]).toContain("first official act of kindness was when Cal helped his mom clean");
    expect(captions?.[2]).toContain("first act of kindness was to buy a drink");
    expect(paragraphs.at(-1)).toContain("small gestures can make big changes");
    expect(paragraphs.join(" ")).not.toMatch(/can be reached at|In case you missed it|Bionic Boy/);
  });

  it.each([
    ["a contradictory source", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://cowboystatedaily.com/other/"'],
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a changed byline", "Jackie Dorothy", "Another Reporter"],
    ["a changed publication date", "2026-11-22T14:11:00-07:00", "2026-11-12T14:11:00-07:00"],
    ["a changed creation date", "2026-11-12T16:02:25-07:00", "2026-11-22T16:02:25-07:00"],
    ["a changed reported number", "15 lawn bags", "35 lawn bags"],
    ["a changed gallery attribution", "(Courtesy Photo)", "(Photo undisclosed)"],
    ["a competing access gate", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a changed furniture boundary", "In case you missed it", "This additional reporting belongs in the article"],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("/11/22/", "/11/12/"), url.replace("thermopolis-boy", "different-report")])(
    "does not transfer the capture to %s",
    address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});
