import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";

const url = new URL("https://journal.example.org/news/library-garden");
const route = { kind: "discovered" as const, canonicalUrl: url.href,
  publisher: { id: "fixture", name: "Local journal", domain: url.hostname, revision: 1, language: "und" } };
const paragraphs = [
  "The volunteers who tend the library garden counted each new seedling at the start of the week. They recorded their observations in a notebook and left it beside the tools so other gardeners could add their own notes.",
  "When the students returned the following month, they used the notebook to plan the autumn harvest. Every visitor could take home a basket and learn how the different varieties had grown.",
];
const markup = paragraphs.map(text => `<p>${text}</p>`).join("");
const article = (body: string, head = "", canonical = url.href) =>
  Buffer.from(`<html lang="fr"><head><link rel="canonical" href="${canonical}">${head}</head><body><main><h1>Library garden</h1>${body}</main></body></html>`);
const schema = (body: object) => `<script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", headline: "Library garden", ...body })}</script>`;
const run = (page: Buffer) => extractArticle(page, url, route);

const docUrl = new URL("https://www.doc.govt.nz/news/media-releases/2026-media-releases/library-garden/");
const docTitle = "Library garden opens";
const docPerex = "The park and its volunteers open their first public garden this week.";
const docDate = '<p><span class="block">Date:&nbsp;24 November 2026</span><span>Source:&nbsp;DOC and the park</span></p>';
const docSource = '<span>Source:&nbsp;DOC and the park</span>';
const docPromo = '<div><div class="block abntileblock"><div><abn-page-tile><template #title><h2>More promotions</h2></template></abn-page-tile></div></div></div>';
const docBackground = "<h2>Background information</h2><p>The park has maintained a public collection since 1980.</p>";
const docContact = '<h2>Contact</h2><div><p>For media enquiries contact:</p><p><a href="mailto:press@example.org">press@example.org</a></p></div>';
const docBox = `<doc-content-box type="main-content"><div class="pagedoc">${docDate}${markup}<p><a href="https://nznaturefund.org/projects/library-gardens/">More about the project</a></p>${docBackground}${docPromo}${docContact}</div></doc-content-box>`;
const docPage = (body = docBox, head = "", pageUrl = docUrl.href) =>
  `<html class="vue-hidden" lang="en-nz"><head><meta property="og:url" content="${pageUrl}"><meta property="og:title" content="${docTitle}"><meta property="og:description" content="${docPerex}"><meta property="og:type" content="article">${head}</head><body>
    <noscript><h1>Enable JavaScript</h1></noscript><doc-page-title id="main-heading">${docTitle}</doc-page-title>
    <main><doc-introduction-text>${docPerex}</doc-introduction-text>${body}</main></body></html>`;
const runDoc = (page: string, pageUrl = docUrl) => extractArticle(Buffer.from(page), pageUrl, {
  ...route, canonicalUrl: pageUrl.href, publisher: { ...route.publisher, domain: pageUrl.hostname },
});

const npsUrl = new URL("https://www.nps.gov/pais/learn/news/library-garden.htm");
const npsDate = "News Release Date: November 9, 2026 Contact: U.S. Fish &amp; Wildlife Service Contact: National Park Service";
const npsEnd = "<p>-FWS &amp; NPS-</p><p>The U.S. Fish and Wildlife Service works with others to conserve wildlife.</p>" +
  "<p>About the National Park Service. Public lands are open.</p><p>RSS Feed | What is RSS?</p>";
const npsPage = (body = `<p>${npsDate}</p>${markup}${npsEnd}`, pageUrl = npsUrl.href) =>
  `<html lang="en"><head><meta property="og:url" content="${pageUrl}"></head><body>` +
  '<main><div class="ColumnMain"><h2 class="super-header">News Release</h2><h1 class="page-title">Library garden</h1>' +
  '<figure class="nps-news-release__image"><img src="/pais/learn/news/images/library.jpg"><figcaption>Garden at harvest.</figcaption></figure>' +
  `<div class="usa-prose nps-news-release__body">${body}</div></div></main></body></html>`;
const runNps = (page: string) => extractArticle(Buffer.from(page), npsUrl, {
  ...route, canonicalUrl: npsUrl.href, publisher: { ...route.publisher, domain: npsUrl.hostname },
});

const leicesterUrl = new URL("https://news.leicester.gov.uk/news-articles/2026/november/library-garden/");
const leicesterLead = paragraphs[0].replace("library garden", "library & garden");
const leicesterParagraphs = [leicesterLead, ...paragraphs.slice(1)];
const leicesterMarkup = `<p><span class="lead">${leicesterLead.replace("&", "&amp;")}</span></p><p>${paragraphs[1]}</p><p>&nbsp;</p>`;
const leicesterBoundary = '<div class="divider"></div><h2 class="related-news__title">Read something else...</h2>';
const leicesterDate = "<p>Published on Friday, November 27, 2026</p>";
function leicesterPage(body = leicesterMarkup, extra: Record<string, unknown> = {}, pageUrl = leicesterUrl) {
  const json = JSON.stringify({
    "@type": "Article", headline: "Library garden", mainEntityOfPage: { "@id": pageUrl.href },
    datePublished: "11/27/2026 11:15:25 AM",
    articleBody: `${leicesterLead.replace("&", "&amp;amp;")}\r\n${paragraphs[1]}\r\n&#160;`,
    ...extra,
  }).replaceAll("\\r\\n", "\r\n");
  return `<html lang="en"><head><link rel="canonical" href="${pageUrl.href}">
    <meta property="og:url" content="${pageUrl.href}"><meta property="og:title" content="Library garden">
    <script type="application/ld+json">${json}</script></head><body><main><div class="row">
    <div class="col-12 col-lg-9"><h1 id="skiplinks">Library garden</h1>
    <div class="row"><div class="col-12 col-md-6">${leicesterDate}<p>3 minute read</p></div></div>
    <div class="content">${body}</div>${leicesterBoundary}
    <div class="row"><ul class="news-item__list"><li><p>Unrelated story.</p></li></ul></div></div>
    </div></main></body></html>`;
}
const runLeicester = (page: string, pageUrl = leicesterUrl) => extractArticle(Buffer.from(page), pageUrl, {
  ...route, canonicalUrl: pageUrl.href, publisher: { ...route.publisher, domain: pageUrl.hostname },
});

describe("articles from newly discovered publishers", () => {
  it("extracts the complete Leicester council narrative corroborated by the source's multiline schema", () => {
    expect(runLeicester(leicesterPage())).toMatchObject({ kind: "whole", original: {
      headline: "Library garden", perex: leicesterLead, paragraphs: leicesterParagraphs,
      sourceUrl: leicesterUrl.href, publishedAt: Date.parse("2026-11-27"),
    } });
    expect(runLeicester(leicesterPage().replaceAll("\r\n", "\\r\\n"))).toMatchObject({
      kind: "whole", original: { paragraphs: leicesterParagraphs },
    });
  });

  it.each([
    ["another schema story", leicesterPage(undefined, { mainEntityOfPage: { "@id": "/a-different-story/" } })],
    ["a second story relationship", leicesterPage(undefined, { url: "/a-different-story/" })],
    ["another Open Graph identity", leicesterPage().replace("</head>", '<meta name="og:url" content="/other/"></head>')],
    ["a subscriber gate", leicesterPage().replace(leicesterBoundary, `<aside>Subscribe to continue reading</aside>${leicesterBoundary}`)],
    ["structured text left over", leicesterPage(`<p><span class="lead">${leicesterLead}</span></p>`)],
    ["a paragraph with omitted reporting", leicesterPage(leicesterMarkup.replace("autumn harvest", '<span class="Enhancement">autumn harvest</span>'))],
    ["a lead which differs from the emitted first paragraph", leicesterPage(
      leicesterMarkup.replace("add their own notes", 'add <span class="Enhancement">their own </span>notes'),
      { articleBody: leicesterParagraphs.join("\r\n").replace("their own ", "") },
    )],
    ["paragraph boundaries which disagree", leicesterPage(undefined, { articleBody: leicesterParagraphs.join(" ") })],
    ["an unclosed paragraph", leicesterPage().replace("</span></p>", "</span>")],
    ["an unverified narrative", leicesterPage(undefined, { articleBody: undefined })],
    ["no end boundary", leicesterPage().replace(leicesterBoundary, "")],
    ["a competing body", leicesterPage().replace("</main>", `<div itemprop="articleBody">${markup}</div></main>`)],
    ["a duplicate content body", leicesterPage().replace(leicesterBoundary, `<div class="content">${markup}</div>${leicesterBoundary}`)],
    ["reporting outside the body", leicesterPage().replace(leicesterBoundary, `<p>A different report.</p>${leicesterBoundary}`)],
    ["extra content after related stories", leicesterPage().replace("</ul>", "</ul><p>Reporting resumes here.</p>")],
    ["an inconsistent structured date", leicesterPage(undefined, { datePublished: "11/26/2026 11:15:25 AM" })],
    ["an invalid calendar date", leicesterPage(undefined, { datePublished: "11/31/2026 11:15:25 AM" })
      .replace(leicesterDate, "<p>Published on Tuesday, November 31, 2026</p>")],
    ["an inconsistent weekday", leicesterPage().replace("Friday, November", "Monday, November")],
  ])("holds a Leicester council article with %s", (_, page) => {
    expect(runLeicester(page).kind).toBe("hold");
  });

  it.each([
    new URL("https://leicester.example.org/news-articles/2026/november/library-garden/"),
    new URL("https://news.leicester.gov.uk/categories/library-garden/"),
  ])("does not apply the Leicester article template to %s", pageUrl => {
    expect(runLeicester(leicesterPage(undefined, {}, pageUrl), pageUrl).kind).toBe("hold");
  });

  it("extracts the visible narrative, attribution and figures of a joint NPS release", () => {
    expect(runNps(npsPage())).toMatchObject({ kind: "whole", original: {
      headline: "Library garden", perex: paragraphs[0], paragraphs, captions: ["Garden at harvest."],
      byline: "U.S. Fish & Wildlife Service and National Park Service", publishedAt: Date.parse("2026-11-09"),
    } });
  });

  it.each([
    ["missing agency boundary", npsPage().replace("-FWS &amp; NPS-", "Report continues")],
    ["reporting after the agency boundary", npsPage().replace(npsEnd, npsEnd + "<p>New reporting follows.</p>")],
    ["invalid calendar date", npsPage().replace("November 9", "November 31")],
    ["different canonical story", npsPage(undefined, "https://www.nps.gov/pais/learn/news/other.htm")],
    ["competing story identity", npsPage().replace("</head>", '<meta name="og:url" content="/other.htm"></head>')],
    ["competing visible story body", npsPage().replace("</main>", `<article><div itemprop="articleBody">${markup}</div></article></main>`)],
    ["reporting next to the release", npsPage().replace("</div></main>", '<div class="ArticleTextGroup">More reporting follows.</div></div></main>')],
  ])("holds a joint NPS release with %s", (_, page) => {
    expect(runNps(page).kind).toBe("hold");
  });

  it("extracts a DOC media release from its visible title, intro, attribution and narrative boundary", () => {
    const extraMetadata = '<meta name="author" content="Metadata Writer">' +
      '<meta property="article:published_time" content="2026-11-25">';
    expect(runDoc(docPage(docBox, extraMetadata))).toMatchObject({
      kind: "whole", original: {
        headline: docTitle, perex: docPerex, byline: "DOC and the park", language: "en", sourceUrl: docUrl.href,
        publishedAt: Date.parse("2026-11-24"), paragraphs: [
          ...paragraphs, "Background information", "The park has maintained a public collection since 1980.",
        ],
      },
    });
  });

  it("extracts the complete date-only DOC release without falling back to an author meta tag", () => {
    const datedOnly = docBox.replace(docSource, "");
    const page = docPage(datedOnly, '<meta name="author" content="Unrelated Website Owner">');
    expect(runDoc(page)).toMatchObject({
      kind: "whole", original: {
        headline: docTitle, perex: docPerex, byline: undefined, sourceUrl: docUrl.href,
        publishedAt: Date.parse("2026-11-24"), paragraphs: [
          ...paragraphs, "Background information", "The park has maintained a public collection since 1980.",
        ],
      },
    });
  });

  it.each([
    ["hidden headline", docPage().replace('<doc-page-title id="main-heading"', '<doc-page-title hidden id="main-heading"')],
    ["mismatched Open Graph title", docPage().replace(`content="${docTitle}"`, 'content="A different story"')],
    ["mismatched Open Graph description", docPage().replace(`content="${docPerex}"`, 'content="An unrelated story summary"')],
    ["duplicate title metadata", docPage(docBox, '<meta property="og:title" content="A different story">')],
    ["competing visible headline", docPage().replace("<main>", "<main><h1>A different story</h1>")],
    ["hidden introduction", docPage().replace("<doc-introduction-text>", "<doc-introduction-text hidden>")],
    ["hidden date", docPage().replace('class="block">Date:', 'class="block" hidden>Date:')],
    ["invalid calendar date", docPage().replace("24 November 2026", "31 November 2026")],
    ["hidden source beside the visible date", docPage().replace(docSource, '<span hidden>Source: Hidden author</span>')],
    ["hidden source inside the date label", docPage().replace("November 2026</span>", 'November 2026<span hidden>Source: Hidden author</span></span>')],
    ["separate competing date paragraph", docPage().replace(docDate, docDate + '<p><span>Date: 22 November 2026</span></p>')],
    ["hidden competing source paragraph", docPage().replace(docDate, '<p hidden><span>Source: Alternate author</span></p>' + docDate)],
    ["hidden text before a competing source", docPage().replace(docDate, docDate + '<p><span hidden>Field label</span><span>Source: Alternate author</span></p>')],
    ["separate malformed date without spacing", docPage().replace(docDate, docDate + '<p><span>Date:31 November 2026</span></p>')],
    ["malformed second metadata label", docPage().replace(docSource, "<span>Contact: Media desk</span>")],
    ["wrong parent", docPage(docBox.replace('type="main-content"', 'type="footer"'))],
    ["nested body", docPage(docBox.replace('<div class="pagedoc">', '<section><div class="pagedoc">').replace('</doc-content-box>', '</section></doc-content-box>'))],
    ["missing explicit box close", docPage(docBox.replace("</doc-content-box>", ""))],
    ["other content alongside the body", docPage(docBox.replace("</doc-content-box>", "<p>A separate article.</p></doc-content-box>"))],
    ["multiple bodies", docPage(docBox + docBox)],
    ["missing contact boundary", docPage(docBox.replace("<h2>Contact</h2>", "<h2>Media directory</h2>"))],
    ["an unrelated section named Contact", docPage(docBox.replace("For media enquiries contact:", "Further reporting follows."))],
    ["reporting alongside the promo tile", docPage(docBox.replace(docPromo, docPromo.replace("<div>", "<div><p>More reporting.</p>")))],
    ["publisher canonical pointing to other text", docPage(docBox, '<link rel="canonical" href="/other-story/">')],
    ["Open Graph URL pointing to other text", docPage(docBox, "", docUrl.origin + "/other-story/")],
    ["misleading URL meta name preceding the real Open Graph URL", docPage(docBox, "", docUrl.origin + "/other-story/")
      .replace("<head>", `<head><meta name="og:url" content="${docUrl.href}">`)],
    ["visible subscriber notice", docPage(docBox + "<button>Sign in to continue reading</button>")],
    ["continuation after the contact boundary", docPage(docBox.replace(docContact, docContact + '<a href="?page=2" rel="next">Next page</a>'))],
  ])("holds a DOC release with %s", (_, page) => {
    expect(runDoc(page).kind).toBe("hold");
  });

  it.each([
    new URL(docUrl.pathname, url.origin),
    new URL("/news/library-garden/", docUrl.origin),
  ])("keeps the custom DOC body marker out of other routes (%s)", pageUrl => {
    expect(runDoc(docPage(docBox, "", pageUrl.href), pageUrl).kind).toBe("hold");
  });

  it.each(['itemprop="articleBody"', 'class="ArticlePage-articleBody"', 'class="article-body"'])("reads visible story boundaries marked by %s", marker => {
    const figure = '<figure><img src="/library.jpg"><figcaption>Garden at harvest. Photo: Robin Field</figcaption></figure>';
    const page = article(`<article><div ${marker}><header>Share this</header>${markup}${figure}<aside>Subscribe</aside><footer>Related news</footer></div></article>`, '<meta property="og:image" content="/library.jpg">');
    expect(run(page)).toMatchObject({ kind: "whole", original: { headline: "Library garden", language: "fr", paragraphs, figures: [{ credit: "Robin Field", lead: true }] } });
  });

  it("uses the publisher's valid schema date and byline and the visible figure attribution", () => {
    const figure = '<figure><img src="/garden.jpg"><figcaption>Garden planting. <cite><a href="/photographers/robin">Robin Field</a></cite></figcaption></figure>';
    const metadata = '<meta property="article:published_time" content="2026-11-20T13:53:08">' +
      schema({ datePublished: "2026-11-20T13:53:08Z", author: [{ name: "First Writer" }, { name: "Second Writer" }] });
    const page = article(`<article><div itemprop="articleBody">${markup}${figure}</div></article>`, metadata);
    expect(run(page)).toMatchObject({ kind: "whole", original: { byline: "First Writer, Second Writer",
      publishedAt: Date.parse("2026-11-20T13:53:08Z"), figures: [{ credit: "Robin Field", creditUrl: url.origin + "/photographers/robin" }] } });
  });

  it("uses a visible article corroborated by matching structured text", () => {
    expect(run(article(`<article>${markup}</article>`, schema({ articleBody: paragraphs.join(" ") })))).toMatchObject({kind: "whole", original: { paragraphs }});
  });

  it("uses the public-radio article body without neighboring page furniture", () => {
    const body = `<div class="ArtP-articleBody">${markup}</div>`;
    const page = article(`<article class="ArtP-mainContent"><p>Share or listen.</p>${body}<p>More announcements.</p></article>`);
    expect(run(page)).toMatchObject({ kind: "whole", original: { paragraphs } });
    expect(run(article(`<article>${body}</article>`))).toEqual({ kind: "hold", reason: "partial-extraction" });
    expect(run(article(`<article class="ArtP-mainContent">${body}${body}</article>`)).kind).toBe("hold");
    const continuation = article(`<article class="ArtP-mainContent">${body}<a href="?page=2" rel="next">Next page</a></article>`);
    expect(run(continuation).kind).toBe("hold");
  });

  it("omits the KLCC copyright footer only at the end of its article body", () => {
    const klccUrl = new URL("https://www.klcc.org/news/library-garden");
    const klccRoute = { ...route, canonicalUrl: klccUrl.href, publisher: { ...route.publisher, domain: klccUrl.hostname } };
    const notice = "Copyright 2026, KLCC.";
    const report = (url: URL) => article(`<article class="ArtP-mainContent"><div class="ArtP-articleBody"><p>${notice}</p>${markup}<p>${notice}</p></div></article>`, "", url.href);
    expect(extractArticle(report(klccUrl), klccUrl, klccRoute)).toMatchObject({
      kind: "whole", original: { paragraphs: [notice, ...paragraphs] },
    });
    expect(run(report(url))).toMatchObject({ kind: "whole", original: { paragraphs: [notice, ...paragraphs, notice] } });
  });

  it("keeps a public-radio inline figure credit with the image", () => {
    const figure = '<figure class="Figure"><div class="Figure-content"><img src="/map.jpg">' +
      '<div class="Figure-credit-container"><div class="Figure-credit">Courtesy of the local archive</div></div>' +
      '<figcaption class="Figure-caption">Map of the gardens.</figcaption></div></figure>';
    const page = article(`<article class="ArtP-mainContent"><div class="ArtP-articleBody">${markup}${figure}</div></article>`);
    expect(run(page)).toMatchObject({ kind: "whole", original: {
      paragraphs, captions: ["Map of the gardens."],
      figures: [{ caption: "Map of the gardens.", credit: "Courtesy of the local archive" }],
    } });
  });

  it("omits KTAR's subscription prompt and related links but keeps reporting about aid", () => {
    const ktarUrl = new URL("https://ktar.com/news/library-garden");
    const ktarRoute = { ...route, canonicalUrl: ktarUrl.href, publisher: { ...route.publisher, domain: ktarUrl.hostname } };
    const attributed = "A volunteer said readers interested in helping could contact the local food bank.";
    const newsletter = '<p><em><a href="/newsletters/">Subscribe to the KTAR Daily Connect newsletter</a> for updates.</em></p>';
    const related = '<div class="related-row"><p>Other headlines unrelated to the library.</p></div>';
    const page = article(`<article><div class="story_body">${markup}${newsletter}<p>${attributed}</p>${related}</div></article>`, "", ktarUrl.href);
    expect(extractArticle(page, ktarUrl, ktarRoute)).toMatchObject({
      kind: "whole", original: { paragraphs: [...paragraphs, attributed] },
    });
  });

  it.each([
    article(`<div itemprop="articleBody">${markup}</div>`, '<meta property="og:type" content="video.other">'),
    article(`<div itemprop="articleBody">${markup}</div>`, schema({ mainEntityOfPage: { "@id": "/a-different-story" } })),
    article(`<article><div itemprop="articleBody">${markup}</div><aside>Unlock the full story with a free account</aside></article>`),
    article(`<article><div itemprop="articleBody">${markup}<a href="?page=2">Continue reading on page 2</a></div></article>`),
    article("", schema({ articleBody: paragraphs.join(" ") })),
    article(`<article itemprop="articleBody">${markup}</article>`, schema({ wordCount: "500" })),
    article(`<article>${markup}</article>`, schema({ articleBody: paragraphs.join(" ") + " The rest of the report follows here." })),
    article(`<div itemprop="articleBody">${markup}<button>Sign in to continue reading</button></div>`),
    article(`<div itemprop="articleBody">${markup}</div><div itemprop="articleBody">${markup}</div>`),
    article(`<div itemprop="articleBody">${markup}</div>`, "", "https://other.example.org/original"),
  ])("holds ambiguous, gated or partial text", page => { expect(run(page).kind).toBe("hold"); });
});
