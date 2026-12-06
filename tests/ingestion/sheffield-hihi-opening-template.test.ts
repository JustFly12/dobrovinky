import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://sheffield.ac.uk/news/endangered-birds-thrive-nature-boosts-decades-long-new-zealand-reforestation-project";
const archive = process.env.DOBROVINKY_T506_SHEFFIELD_HIHI_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact University of Sheffield hihi research release", () => {
  it("keeps all summary and body blocks, the repeated lead, and both privately credited photo positions", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("61b67a63991456af7162a9048ad72286e8afa4a9fde55d3ba097f1b8276f10a1");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", byline: undefined,
      headline: "Endangered birds thrive as nature boosts decades-long New Zealand reforestation project",
      publishedAt: Date.parse("2026-12-03T12:54:56Z"), figures: [],
      captions: ["Credit: Martin Sanders", "Credit: Martin Sanders"],
    } });
    if (result.kind !== "whole") return;
    const { perex, paragraphs } = result.original;
    expect(paragraphs).toHaveLength(23);
    expect(sha256(JSON.stringify(paragraphs))).toBe("fbb92cc813c0fb6b68c1bbb32c16e4c2344d366371a200cdd270acebddef4e57");
    expect(perex).toBe(paragraphs[3]);
    expect(paragraphs[0]).toContain("seven per cent similarity");
    expect(paragraphs[6]).toContain("multi-year breeding data");
    expect(paragraphs[11]).toMatch(/proximity to food sources .* was not found to boost chick survival/);
    expect(paragraphs[15]).toContain("could apply to other endangered forest-specialist species");
    expect(paragraphs.at(-1)).toContain("the decades to come");
    expect(paragraphs.join(" ")).not.toMatch(/Centres of excellence|Communications and Media Officer|Credit: Martin Sanders/);
  });

  it.each([
    ["a different canonical", `rel="canonical" href="${url}"`, 'rel="canonical" href="https://sheffield.ac.uk/news/other"'],
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["an extra OG identity", "</head>", `<meta property="og:url" content="${url}"></head>`],
    ["a changed OG variant", 'property="og:type" content="news"', 'property="og:type" content="website"'],
    ["a changed date", "2026-12-03T12:54:56+00:00", "2026-12-02T12:54:56+00:00"],
    ["another study", "10.1111/1365-2664.70679", "10.1111/1365-2664.70670"],
    ["an altered detail", "boost chick survival", "reliably boosted chick survival"],
    ["a differently credited photo", "Credit: Martin Sanders", "Credit: Another Photographer"],
    ["a competing access block", "</body>", '<div class="paywall">Subscribe to continue reading</div></body>'],
    ["a continuation link", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("new-zealand", "united-kingdom")])("does not transfer the capture to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});

it("keeps the news variant held for a complete but unrelated article", () => {
  const unrelated = "https://sheffield.ac.uk/news/an-unrelated-report";
  const article = `<!doctype html><html lang="en"><head><link rel="canonical" href="${unrelated}">
    <meta property="og:url" content="${unrelated}"><meta property="og:type" content="article"></head>
    <body><article><h1>A separate report</h1><div itemprop="articleBody">
    <p>The team met on Saturday to review a project and compared the results with the earlier figures. The report describes the completed project and gives readers a clear account of the changes that followed.</p>
    <p>Residents attended the meeting and asked questions about the results. The organizers shared a written report and explained how they had collected the figures, including how they had recorded observations for later comparison.</p>
    </div></article></body></html>`;
  expect(run(article, unrelated).kind).toBe("whole");
  expect(run(article.replace('content="article"', 'content="news"'), unrelated))
    .toMatchObject({ kind: "hold", reason: "article-variant" });
});
