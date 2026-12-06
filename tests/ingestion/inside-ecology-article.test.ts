import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = new URL("https://insideecology.com/2026/11/12/library-garden/");
const first = "The volunteers who tend the library garden counted each new seedling at the start of the week. They recorded their observations in a notebook and left it beside the tools.";
const last = "When students returned the following month, they used the notebook to plan the autumn harvest. Every visitor could take home a basket and learn how the different varieties had grown.";
const caption = "Photo: The library garden by Robin Field";
const date = "2026-11-12T11:59:38Z";
const dateLabel = '<div class="entry-meta"><div class="meta-item date"><span class="updated">12th November 2026</span></div></div>';

function page(address = url) {
  return `<html lang="en-GB"><head><link rel="canonical" href="${address.href}">
  <meta property="og:url" content="${address.href}"><meta property="og:type" content="article">
  <meta property="og:image" content="/wp-content/uploads/garden.jpeg">
  <meta name="author" content="Inside Ecology"><meta property="article:published_time" content="${date}">
  </head><body><main id="main" class="main-box main-box-single">
  <article id="post-123" class="vce-single type-post status-publish">
  <header class="entry-header"><h1 class="entry-title">Library garden</h1></header>
  <div class="meta-image"><img class="wp-post-image" src="/wp-content/uploads/garden-810x540.jpeg"
    srcset="/wp-content/uploads/garden-810x540.jpeg 810w, /wp-content/uploads/garden.jpeg 900w" alt="A garden"></div>
  <div class="entry-content"><p class="wp-block-paragraph">${first}</p><p class="wp-block-paragraph">${last}</p>
  <hr class="wp-block-separator"><p class="wp-block-paragraph"><em>${caption}</em></p>
  <div class="g g-3"><div class="g-single a-26"><a href="/advertise-on-inside-ecology/"><img src="/advertisement.png"></a></div></div></div>
  <footer class="entry-footer"></footer><div class="vce-share-bar">Social sharing tools</div></article></main>
  <article class="vce-post"><h2>Another article</h2><p>Unrelated material.</p></article></body></html>`;
}

function run(html = page(), address = url) {
  return extractArticle(Buffer.from(html), address, linkPublisher(address.href)!.route);
}

describe("Inside Ecology WordPress articles", () => {
  it("keeps the explicit narrative and ties the trailing photo credit to the matching lead image", () => {
    expect(run()).toMatchObject({ kind: "whole", original: {
      language: "en", headline: "Library garden", perex: first, paragraphs: [first, last], captions: [caption],
      byline: "Inside Ecology", publishedAt: Date.parse(date), sourceUrl: url.href,
      figures: [{ url: url.origin + "/wp-content/uploads/garden.jpeg", caption, credit: "Robin Field", alt: "A garden", lead: true }],
    } });
  });

  it.each([
    ["paywall", page().replace(`>${first}`, ` data-paywall="true">${first}`), "paywall"],
    ["external access notice", page().replace("</main>", '</main><aside>Subscribe to continue reading</aside>'), "partial-extraction"],
    ["canonical mismatch", page().replace(`href="${url.href}"`, 'href="/2026/11/12/other-garden/"'), "article-canonical"],
    ["continuation", page().replace("</head>", '<link rel="next" href="?page=2"></head>'), "partial-extraction"],
    ["WordPress footer pagination", page().replace("</footer>", '<nav class="page-links"><a class="post-page-numbers" href="/2026/11/12/library-garden/2/">2</a></nav></footer>'), "partial-extraction"],
    ["generic body marker with a missing publisher post marker", page()
      .replace("vce-single ", "").replace('<div class="entry-content">', '<div class="entry-content" itemprop="articleBody">'), "partial-extraction"],
    ["truncated document", page().replace("</html>", ""), "partial-extraction"],
    ["unclosed paragraph", page().replace(`${last}</p>`, last), "partial-extraction"],
    ["missing footer boundary", page().replace('<footer class="entry-footer"></footer>', ''), "partial-extraction"],
    ["unrecognized terminal text", page().replace('<img src="/advertisement.png">', 'Read our special offer'), "partial-extraction"],
  ])("holds on %s", (_, html, reason) => {
    expect(run(html)).toEqual({ kind: "hold", reason });
  });

  it.each([
    ["an earlier author meta", page().replace("<head>", '<head><meta name="author" content="Unrelated Writer">')],
    ["the matching article schema", page().replace("</head>",
      '<script type="application/ld+json">{"@type":"Article","headline":"Library garden","author":{"name":"Unrelated Writer"}}</script></head>')],
    ["a visible post author", page().replace("</header>", '<a rel="author" href="/author/someone/">Unrelated Writer</a></header>')],
  ])("holds when %s conflicts with the publisher byline", (_, html) => {
    expect(run(html)).toEqual({ kind: "hold", reason: "article-metadata" });
  });

  it("accepts agreeing bylines and ignores unrelated article authors", () => {
    const html = page().replace("</head>",
      '<script type="application/ld+json">{"@type":"Article","headline":"Library garden","author":{"name":"Inside Ecology"}}</script></head>')
      .replace("Unrelated material.", 'Unrelated material. <a rel="author" href="/author/someone/">Unrelated Writer</a>');
    expect(run(html)).toMatchObject({ kind: "whole", original: { byline: "Inside Ecology" } });
  });

  it.each([
    ["an earlier Open Graph date", page().replace("<head>", '<head><meta property="article:published_time" content="2022-11-12T11:59:38Z">')],
    ["a matching article schema date", page().replace("</head>",
      '<script type="application/ld+json">{"@type":"Article","headline":"Library garden","datePublished":"2026-11-12T12:59:38Z"}</script></head>')],
    ["a date outside the calendar", page().replace(date, "2026-02-31T11:59:38Z")],
    ["an invalid matching article schema date", page().replace("</head>",
      '<script type="application/ld+json">{"@type":"Article","headline":"Library garden","datePublished":123}</script></head>')],
    ["a contradictory date label", page().replace("</header>", dateLabel.replace("12th", "13th") + "</header>")],
    ["an invalid date label", page().replace("</header>", dateLabel.replace("12th", "99th") + "</header>")],
    ["a conflicting publication time in the article header", page().replace("</header>",
      '<time itemprop="datePublished" datetime="2026-11-12T10:59:38Z">12 November 2026</time></header>')],
  ])("holds on %s", (_, html) => {
    expect(run(html)).toEqual({ kind: "hold", reason: "article-metadata" });
  });

  it("uses the precise instant when equivalent publication timestamps and the calendar display agree", () => {
    const html = page().replace("</head>", `
      <meta name="datePublished" content="2026-11-12">
      <meta property="article:modified_time" content="2026-11-30T06:00:00Z">
      <script type="application/ld+json">{"@type":"Article","headline":"Library garden","datePublished":"2026-11-12T12:59:38+01:00","dateModified":"2026-11-30T06:00:00Z"}</script>
      <script type="application/ld+json">{"@type":"Article","headline":"Another article","datePublished":"2001-01-01"}</script></head>`)
      .replace("</header>", dateLabel + '<time itemprop="dateModified" datetime="2026-11-30">Modified</time></header>')
      .replace("Unrelated material.", '<time itemprop="datePublished" datetime="2021-11-12">A recommendation</time>')
      .replace("</footer>", '<time datetime="2026-11-21">A comment</time></footer>');
    expect(run(html)).toMatchObject({ kind: "whole", original: { publishedAt: Date.parse(date) } });
  });

  it("preserves a verified date-only publication when the publisher gives no time", () => {
    const html = page().replace(`<meta property="article:published_time" content="${date}">`, "")
      .replace("</header>", dateLabel + "</header>");
    expect(run(html)).toMatchObject({ kind: "whole", original: { publishedAt: Date.parse("2026-11-12") } });
  });

  it("compares the displayed calendar day in the publisher's time zone", () => {
    const summerUrl = new URL("/2026/07/13/library-garden/", url.origin);
    const summerDate = "2026-07-12T23:30:00Z";
    const html = page(summerUrl).replace(date, summerDate)
      .replace("</header>", dateLabel.replace("12th November", "13th July") + "</header>");
    expect(run(html, summerUrl)).toMatchObject({ kind: "whole", original: { publishedAt: Date.parse(summerDate) } });
  });

  it("keeps this layout off another origin and does not infer a credit for a different social image", () => {
    const otherOrigin = new URL(url.pathname, "https://journal.example.org");
    expect(run(page(otherOrigin), otherOrigin)).toEqual({ kind: "hold", reason: "partial-extraction" });
    const result = run(page().replace('content="/wp-content/uploads/garden.jpeg"', 'content="/other.jpeg"'));
    expect(result).toMatchObject({ kind: "whole", original: { captions: [caption], figures: [{ url: url.origin + "/other.jpeg" }] } });
    if (result.kind === "whole") expect(result.original.figures[0]?.credit).toBeUndefined();
  });
});
