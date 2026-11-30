import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { parseFeed } from "../../lib/ingestion/feed";
import { extractArticle } from "../../lib/ingestion/article";
import { pilots } from "../../lib/ingestion/sources";

const source = pilots.find(pilot => pilot.source.id === "sciencemag-cz")!;
const url = new URL("https://sciencemag.cz/garden-telescope/");
const first = "Observers spent several quiet evenings assembling a small telescope in a community garden. The instrument gives visitors a practical way to compare the brightness and color of neighboring stars.";
const last = "The completed telescope stays in the garden so that future visitors can verify the same observations using the original annotated chart. Volunteers recorded the measurements and left the instructions next to the instrument.";
function page(body: string, extras = "") {
  return Buffer.from(`<!doctype html><html lang="cs"><head><meta property="og:title" content="Garden Telescope">
    <meta name="author" content="Example Author"><meta property="article:published_time" content="2026-09-01T08:00:00Z">
    <link rel="canonical" href="${url.href}">${extras}</head><body><article id="the-post">
    <div class="entry">${body}</div></article></body></html>`);
}

describe("feed adapters", () => {
  it("preserves recorded RSS fields and safely extracts plain text from markup", () => {
    const xml = `<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><item>
      <guid isPermaLink="false">field-1</guid><title>Quiet &amp; curious</title><link>${url.href}</link>
      <description><![CDATA[<p>A sample paragraph.</p><script>discard()</script>]]></description>
      <category>Věda</category><media:thumbnail url="https://sciencemag.cz/wp-content/uploads/sample.jpg"/>
      </item></channel></rss>`;
    expect(parseFeed(Buffer.from(xml))).toEqual([{
      title: "Quiet & curious", url: url.href, id: "field-1", description: "A sample paragraph.",
      categories: ["Věda"], imageUrls: ["https://sciencemag.cz/wp-content/uploads/sample.jpg"],
    }]);
  });

  it("distinguishes an empty feed from damaged XML, HTML, DTDs and malformed entries", () => {
    expect(parseFeed(Buffer.from("<rss><channel/></rss>"))).toEqual([]);
    for (const input of ["<rss><channel>", "<html/>", "<!DOCTYPE rss><rss><channel/></rss>",
      "<rss><channel><item><description>No link or headline</description></item></channel></rss>"]) {
      expect(() => parseFeed(Buffer.from(input))).toThrow("feed-malformed");
    }
  });
});

describe("article boundary", () => {
  it("preserves full ordered blocks and captions while removing promotional and active content", () => {
    const result = extractArticle(page(`<p>${first}</p><h2>Night observations</h2>
      <figure><img src="/wp-content/uploads/telescope.jpg" alt="Instrument"><figcaption>Photo: Example Creator</figcaption></figure>
      <form><p>Subscription advertisement</p></form><script>alert("ignore")</script><p>${last}</p>
      <div id="related_posts"><p>Related article with many distracting words</p></div>`), url, source);
    expect(result).toMatchObject({
      kind: "whole",
      original: {
        headline: "Garden Telescope", perex: first, byline: "Example Author", publishedAt: Date.parse("2026-09-01T08:00:00Z"),
        paragraphs: [first, "Night observations", last], captions: ["Photo: Example Creator"],
        figures: [{ url: "https://sciencemag.cz/wp-content/uploads/telescope.jpg",
          caption: "Photo: Example Creator", credit: "Example Creator", alt: "Instrument" }],
      },
    });
  });

  it("holds an explicit paywall, a long teaser, and a missing article end", () => {
    const paywall = page(`<p>${first}</p><p>${last}</p>`,
      '<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":false}</script>');
    expect(extractArticle(paywall, url, source)).toEqual({ kind: "hold", reason: "paywall" });
    expect(extractArticle(page(`<p>${first}</p><p>${last}</p><p>Subscribe to continue reading</p>`), url, source))
      .toEqual({ kind: "hold", reason: "partial-extraction" });
    expect(extractArticle(Buffer.from(page(`<p>${first}</p><p>${last}</p>`).toString().split("</article>")[0]), url, source))
      .toEqual({ kind: "hold", reason: "partial-extraction" });
  });
});

it("parses Atom alternate and enclosure links without accepting an Atom self link as a story", () => {
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry>
    <id>fixture-atom-1</id><title type="html">An &amp;lt;b&amp;gt;instrument&amp;lt;/b&amp;gt;</title>
    <link rel="self" href="https://sciencemag.cz/feed/"/><link rel="alternate" href="${url.href}"/>
    <link rel="enclosure" type="image/png" href="https://sciencemag.cz/wp-content/uploads/part.png"/>
    <category term="Věda"/><updated>2026-11-28T12:00:00Z</updated><published>2026-11-27T12:00:00Z</published>
    </entry></feed>`;
  expect(parseFeed(Buffer.from(atom))).toMatchObject([{
    id: "fixture-atom-1", url: url.href, categories: ["Věda"],
    imageUrls: ["https://sciencemag.cz/wp-content/uploads/part.png"],
    publishedAt: Date.parse("2026-11-27T12:00:00Z"),
  }]);
});

it("separates Optimist hero alt text from credit and discards its syndication footer", () => {
  const pilot = pilots.find(p => p.source.id === "the-optimist-daily")!;
  const articleUrl = new URL("https://www.optimistdaily.com/2026/11/garden-telescope/");
  const html = Buffer.from(`<html lang="en"><head><meta name="author" content="The Optimist Editorial Team"></head><body>
    <figure class="banner-single-post"><img src="/wp-content/uploads/garden.jpg">
      <span class="post-date">Image alt text: The garden telescope</span><h1>Garden Telescope</h1></figure>
    <article class="single-post-details"><div class="entry-content">
       <p>BY THE OPTIMIST DAILY EDITORIAL TEAM</p><p>${first}</p><h2>Night observations</h2><p>${last}</p>
       <p>Did this solution stand out? Share it with a friend or support our mission by becoming an Emissary.</p>
    </div></article></body></html>`);
  const result = extractArticle(html, articleUrl, pilot);
  expect(result).toMatchObject({ kind: "whole", original: { paragraphs: [first, "Night observations", last],
    figures: [{ url: "https://www.optimistdaily.com/wp-content/uploads/garden.jpg", alt: "The garden telescope" }] } });
  if (result.kind === "whole") expect(result.original.figures[0].credit).toBeUndefined();
});

it("holds visible subscriber forms while retaining ordinary newsletter forms", () => {
  const body = `<p>${first}</p><p>${last}</p>`;
  const gate = '<form><p>Subscribe to continue reading</p><button>Subscribe</button></form>';
  expect(extractArticle(page(body + gate), url, source)).toEqual({ kind: "hold", reason: "paywall" });
  const newsletter = '<form><p>Subscribe to our newsletter for weekly science stories</p><button>Subscribe</button></form>';
  expect(extractArticle(page(body + newsletter), url, source)).toMatchObject({
    kind: "whole", original: { paragraphs: [first, last] },
  });
  expect(extractArticle(page(body + '<div hidden>' + gate + '</div>'), url, source)).toMatchObject({ kind: "whole" });
});

it("interprets zoned timestamps consistently and rejects timezone-dependent clock values", () => {
  const invoke = (tz: string) => execFileSync(process.execPath, ["--import", "tsx", "-e",
    `const { feedDate } = require("./lib/ingestion/feed.ts");
    process.stdout.write(JSON.stringify([
      feedDate("2026-11-29T12:00:00"), feedDate("2026-11-29 12:00:00"),
      feedDate("2026-11-29T12:00:00Z"), feedDate("2026-11-29T13:00:00+01:00"),
      feedDate("Sun, 29 Nov 2026 13:00:00 +0100"), feedDate("2026-11-29"),
    ]));`], { encoding: "utf8", env: { ...process.env, TZ: tz } });
  const expected = [null, null, Date.UTC(2026, 10, 29, 12), Date.UTC(2026, 10, 29, 12),
    Date.UTC(2026, 10, 29, 12), Date.UTC(2026, 10, 29)];
  expect([JSON.parse(invoke("UTC")), JSON.parse(invoke("Europe/Prague"))]).toEqual([expected, expected]);
});

it("reads the current Sciencemag article body and its own credited lead figure", () => {
  const article = (caption: string) => `<article id="post-41" class="entry type-post status-publish">
    <header class="entry-header"><h1>Community telescope</h1></header>
    <figure class="entry-thumb"><img src="/wp-content/uploads/scope.jpg"><figcaption>${caption}</figcaption></figure>
    <div class="entry-content"><p>${first}</p><p>${last}</p></div><footer>Share this article</footer></article>`;
  const page = (inner: string) => Buffer.from(`<html lang="cs"><head><link rel="canonical" href="${url.href}"></head><body>
    <header><h1>Magazine</h1></header><main>${inner}<article class="related-item"><div class="entry-content">Related news</div></article></main></body></html>`);
  for (const [caption, credit] of [["Kredit: Observatory", "Observatory"], ["(c) Observatory", "Observatory"], ["The telescope", undefined]]) {
    expect(extractArticle(page(article(caption!)), url, source)).toMatchObject({ kind: "whole", original: {
      headline: "Community telescope", paragraphs: [first, last], figures: [{ credit, lead: true, url: url.origin + "/wp-content/uploads/scope.jpg" }],
    } });
  }
  expect(extractArticle(page(article("Photo") + article("Other")), url, source).kind).toBe("hold");
  for (const extra of ['<aside>Subscribe to continue reading</aside>', '<p>Continue reading on the next page</p>',
      '<p>Článek pokračuje na další straně</p>',
      '<nav class="page-links"><a class="post-page-numbers" href="/garden-telescope/2/">2</a></nav>']) {
    const incomplete = article("Photo").replace("<footer>", extra + "<footer>");
    expect(extractArticle(page(incomplete), url, source).kind).toBe("hold");
  }
  expect(extractArticle(page(article("Photo") + '<nav class="post-navigation"><a rel="next" href="/different-story/">Další článek</a></nav>'), url, source).kind).toBe("whole");
});
