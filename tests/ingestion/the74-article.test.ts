import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = new URL("https://www.the74million.org/article/library-garden/");
const first = "The volunteers who tend the library garden counted each new seedling at the start of the week. They recorded their observations in a notebook and left it beside the tools.";
const last = "When students returned the following month, they used the notebook to plan the autumn harvest. Every visitor could take home a basket and learn how the different varieties had grown.";
const quote = "“Each seedling has its own record in our notebook,”";
const attribution = "Robin Field, garden coordinator";
const promptTitle = "Add The 74 as a Preferred Source on Google.";
const promptDetail = "Click the button below to ensure that our stories are included in your search results.";
const promotion = `<span class="cta_snippet ft"><strong>${promptTitle}</strong><p style="font-style:italic;">${promptDetail}</p></span>`;
const pullQuote = `<figure class="wp-block-pullquote"><blockquote><p>${quote}</p><cite>${attribution}</cite></blockquote></figure>`;
const markedQuote = `${quote} Field said.`;
const markedAttribution = `Students thanked ${attribution} for overseeing the project.`;
const paragraphs = [first, "The autumn harvest", markedAttribution, markedQuote, "A second volunteer gave another account of the harvest.", last];
const caption = "The students visited the library garden. (Robin Field/The 74)";
const inlineCaption = "The volunteers harvested the pumpkins. (Garden Project)";

const body = `<p>${first}</p><h2>The autumn harvest</h2><p>${markedAttribution}</p>
  ${pullQuote}<p>${markedQuote}</p><blockquote>A second volunteer gave another account of the harvest.</blockquote>
  <figure><img src="/wp-content/uploads/pumpkins.jpg"><figcaption class="wp-element-caption">${inlineCaption}</figcaption></figure>
  <p>${last}</p>${promotion}`;

function article(content = body, pageUrl = url, head = "") {
  return `<html lang="en-US"><head><link rel="canonical" href="${pageUrl.href}">
    <meta property="og:url" content="${pageUrl.href}"><meta property="og:image" content="/social-preview.jpg">
    <meta property="article:published_time" content="2026-11-17T00:00:00Z">${head}</head>
    <body><article class="feature"><div class="article_head" id="feature_header">
    <div id="featured_story_image" style="background-image: url('/wp-content/uploads/garden.jpg')"></div>
    <div id="featured_story_title"><h1>Library garden</h1></div></div><figcaption>${caption}</figcaption>
    <div class="wrap"><div class="article_body"><div class="article_content">
    <div class="byline"><address><a rel="author" href="/about/team/robin/">Robin Field</a></address></div>
    ${content}</div></div></div></article></body></html>`;
}

function run(page: string, pageUrl = url) {
  return extractArticle(Buffer.from(page), pageUrl, linkPublisher(pageUrl.href)!.route);
}

describe("The 74 features", () => {
  it("removes the terminal Google prompt and repeated pull quote and retains all editorial and image evidence", () => {
    expect(run(article())).toMatchObject({ kind: "whole", original: {
      paragraphs, sourceUrl: url.href, byline: "Robin Field", publishedAt: Date.parse("2026-11-17"),
      captions: [inlineCaption, caption],
      figures: [
        { url: url.origin + "/wp-content/uploads/garden.jpg", caption, credit: "Robin Field/The 74", lead: true },
        { url: url.origin + "/wp-content/uploads/pumpkins.jpg", caption: inlineCaption, credit: "Garden Project", lead: false },
      ],
    } });
  });

  it.each([
    ["unique quote", body.replace(markedQuote, "Field recalled a different event.")],
    ["unique credit", body.replace(markedAttribution, "Students thanked another coordinator.")],
    ["extra editorial text", body.replace("</cite>", "</cite><p>A source added an important detail.</p>")],
  ])("retains a publisher-marked pull quote with %s", (_, content) => {
    expect(run(article(content))).toMatchObject({ kind: "whole", original: { paragraphs: expect.arrayContaining([quote, attribution]) } });
  });

  it.each([
    ["the matching paragraph", body.replace(`<p>${markedQuote}</p>`, `<p class="related-articles">${markedQuote}</p>`)],
    ["matching inline text", body.replace(markedQuote, `<span class="related-articles">${quote}</span> Field said.`)],
  ])("retains the pull quote when %s is omitted from the narrative", (_, content) => {
    const result = run(article(content));
    expect(result).toMatchObject({ kind: "whole", original: { paragraphs: expect.arrayContaining([quote]) } });
    if (result.kind === "whole") expect(result.original.paragraphs).not.toContain(markedQuote);
  });

  it.each([
    ["an unclosed figcaption", body.replace(`${inlineCaption}</figcaption>`, inlineCaption)],
    ["an unclosed figure", body.replace(`${inlineCaption}</figcaption></figure>`, `${inlineCaption}</figcaption>`)],
  ])("retains the generic inline caption without inferring credit from %s", (_, content) => {
    const result = run(article(content));
    expect(result.kind).toBe("whole");
    if (result.kind !== "whole") return;
    const figure = result.original.figures.find(image => image.url?.endsWith("/pumpkins.jpg"));
    expect(figure?.caption).toBe(inlineCaption);
    expect(figure?.credit).toBeUndefined();
  });

  it.each([
    ["ordinary prose", body.replace(promotion, `<p>${promptTitle} ${promptDetail}</p>`)],
    ["nonterminal prompt", body.replace(promotion, "").replace(`<p>${last}</p>`, promotion + `<p>${last}</p>`)],
    ["prompt followed by loose editorial text", body + "The reporting continues here."],
    ["expanded prompt", body.replace(promptDetail, promptDetail + " A source added an important detail.")],
  ])("retains %s", (_, content) => {
    const result = run(article(content));
    expect(result.kind).toBe("whole");
    if (result.kind === "whole") expect(result.original.paragraphs.some(text => text.includes(promptTitle))).toBe(true);
  });

  it("keeps the publisher-specific cleanup out of another origin and another route", () => {
    for (const other of [new URL(url.pathname, "https://journal.example.org"), new URL("/news/library-garden/", url.origin)]) {
      expect(run(article(body, other), other)).toMatchObject({
        kind: "whole", original: { paragraphs: expect.arrayContaining([quote, attribution, promptTitle + " " + promptDetail]) },
      });
    }
  });

  it.each([
    ["paywall", article(body.replace("<blockquote>", '<blockquote data-paywall="true">')), "paywall"],
    ["continuation", article(body + '<a href="?page=2" rel="next">Next page</a>'), "partial-extraction"],
    ["mismatched canonical", article().replace(`href="${url.href}"`, 'href="/article/other/"'), "article-canonical"],
    ["unclosed capture", article().replace("</html>", ""), "partial-extraction"],
    ["word-count mismatch", article(body, url, '<script type="application/ld+json">{"@type":"NewsArticle","headline":"Library garden","wordCount":900}</script>'), "partial-extraction"],
    ["structured body mismatch", article(body, url, '<script type="application/ld+json">{"@type":"NewsArticle","headline":"Library garden","articleBody":"Other narrative"}</script>'), "partial-extraction"],
  ])("keeps the ordinary %s check", (_, page, reason) => {
    expect(run(page)).toEqual({ kind: "hold", reason });
  });
});
