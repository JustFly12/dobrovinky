import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.wbur.org/news/2026/12/03/santa-camp-christmas-new-england";
const path = process.env.DOBROVINKY_T506_WBUR_CAPTURE;
const archive = path && readFileSync(path);
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

function mutate(from: string, to: string) {
  const raw = archive!.toString("utf8");
  expect(raw).toContain(from);
  return raw.replace(from, to);
}

it.runIf(!!archive)("replays the exact WBUR web essay with all content and no admitted images", () => {
  expect(sha256(archive!)).toBe("1abcf2c98301a61491765aae241feac2a42734ae31a949cf1e360fd28473bace");
  const result = run(archive!);
  expect(result).toMatchObject({ kind: "whole", original: {
    headline: "Step into Santa Camp, where the stars of Christmas learn the tricks of the trade",
    sourceUrl: url, language: "en", byline: "Tiziana Dearing, Rob Lane", publishedAt: Date.parse("2026-12-03T10:40:59Z"),
    figures: [],
  } });
  if (result.kind !== "whole") return;
  const { paragraphs, captions, perex } = result.original;
  expect(paragraphs).toHaveLength(7);
  expect(captions).toHaveLength(14);
  expect(sha256(paragraphs.slice(0, 4).join("\n"))).toBe("acc5098e372a324e6d5556fbedb12b1c7d180bf34c36d0679c6d42ae6cfcd2e9");
  expect(paragraphs.slice(4).map(quote => quote.split(" — ").at(-1)))
    .toEqual(["Ernie Rousseau", "Paige Youschak Thompson", "Charlie Sherman"]);
  expect(sha256(captions[0])).toBe("a031c8250a5a71c0873cc0678050fdd3f6ed7b81881bbf882a080102dc49ab54");
  const ordered = [...paragraphs.slice(0, 4), ...captions.slice(1, 4), paragraphs[4], ...captions.slice(4, 8),
    paragraphs[5], ...captions.slice(8, 11), paragraphs[6], ...captions.slice(11)];
  expect(sha256(ordered.join("\n"))).toBe("523e1045a5f32de334da0a2fe490b2f64d55b5cc94de4d58ad59fe70d86aebab");
  expect(perex).toMatch(/^WBUR’s Morning Edition host Tiziana Dearing/);
  expect(paragraphs.join(" ")).not.toMatch(/<iframe|Copy the code below|7:27/);
});

describe.runIf(!!archive)("the saved WBUR exception", () => {
  it.each([
    ["a different canonical", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://www.wbur.org/news/another-story"'],
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a conflicting Open Graph URL", `property="og:url" content="${url}"`, 'property="og:url" content="https://www.wbur.org/news/another-story"'],
    ["a competing publication date", "2026-12-03T05:40:59-05:00", "2026-12-04T05:40:59-05:00"],
    ["an app-state date change", '"publishDate":"2026-12-03 05:40:59"', '"publishDate":"2026-12-04 05:40:59"'],
    ["a next page", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a hidden quote", '<blockquote class="article-pullquote breakout">', '<blockquote hidden class="article-pullquote breakout">'],
    ["a truncated in-body final caption", '<figcaption class="article-fig-caption">Santa Camp,', '<figcaption hidden class="article-fig-caption">Santa Camp,'],
    ["a replacement lead caption", "Santas introduce themselves to the group.", "An unrelated lead photograph."],
    ["a competing quote attribution", "class=\"article-pullquote-attribution\">Ernie Rousseau", "class=\"article-pullquote-attribution\">Another person"],
    ["a contradictory app-state quote", '\"author\":\"Ernie Rousseau\"', '\"author\":\"Another person\"'],
    ["a different first paragraph", "there's an annual sleepaway camp for Santa Clauses", "there is no camp for Santa Clauses"],
    ["a visible access gate", "</article>", "<form><button>Subscribe to continue reading</button></form></article>"],
    ["an unexplained capture change", "</body>", "<!-- changed snapshot --></body>"],
  ])("holds on %s", (_, from, to) => {
    expect(run(mutate(from, to)).kind).toBe("hold");
  });

  it.each([url + "/2", url + "?preview=true", url.replace("www.wbur.org", "example.org")])(
    "does not grant completeness to the archived response at %s",
    address => expect(run(archive!, address).kind).toBe("hold"),
  );
});
