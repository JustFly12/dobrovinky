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

describe("articles from newly discovered publishers", () => {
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
