import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = new URL("https://www.iea.org/commentaries/library-garden-access");
const headline = "Tracking electricity at a library garden";
const date = "2026-11-12T14:46:38Z";
const first = "The volunteers recorded how many garden classrooms could use lighting after sunset. This year's survey tracked all of the classrooms that had joined the programme before its first season.";
const last = "The group compared these results with its earlier survey. Occasional outages remain a problem, so the report separates having access to lighting from having a dependable power supply.";
const subheading = "Access and reliability";
const chart = "Classrooms without electricity, 2025";
const note = "The survey excludes classrooms that were closed for renovation.";
const chartPath = "/data-and-statistics/charts/classrooms-without-electricity-2025";
const byline = "Robin Field";
const schema = { "@type": "Article", headline, url: url.href, inLanguage: "en", datePublished: date,
  dateModified: "2026-11-30T14:46:38Z", license: "https://creativecommons.org/licenses/by/4.0/",
  publisher: { "@type": "Organization", name: "International Energy Agency", url: url.origin },
  author: [{ "@type": "Person", name: byline, jobTitle: "Analyst", url: url.origin + "/contributors/robin-field" }] };

function page(address = url) {
  const contributor = address.origin + "/contributors/robin-field";
  return `<html lang="en"><head><link rel="canonical" href="${address.href}">
  <title>${headline} - IEA</title>
  <meta property="og:url" content="${address.href}"><meta property="og:title" content="${headline} - IEA">
  <meta property="og:image" content="/assets/front/images/iea_open_graph.jpg">
  <script type="application/ld+json">${JSON.stringify({ ...schema, url: address.href,
    author: [{ ...schema.author[0], url: contributor }] })}</script></head><body>
  <div data-barba="wrapper" class="page-pjax-wrapper"><div data-barba="container" class="page-pjax-container" data-barba-namespace="commentary">
  <main class="content" id="content" data-main><section class="o-hero-article o-hero-article--commentary">
  <div class="container"><div class="o-hero-article__header"><header class="o-hero-article__title"><h1>${headline}</h1></header>
  <div class="o-hero-article__footer"><p class="o-hero-article__authors"><span class="o-hero-article__avatars"><img src="/robin.jpg" alt="${byline}"></span>
  <span class="o-hero-article__authors"><a href="/contributors/robin-field"><span>${byline}, Analyst</span></a></span>
  <span>Commentary — <time datetime="2026-11-12T15:46:38+01:00">12 November 2026</time></span></p>
  <nav class="o-hero-article__links">Cite Share</nav></div></div></div></section>
  <div class="m-modal" data-modaldialog-id="modal-cite-library-garden-access"><div class="m-modal__body f-body">
  <p>IEA (2026), <i>${headline}</i>, IEA, Paris ${address.href}, Licence: CC BY 4.0</p></div></div>
  <div class="m-block-wrapper" data-behavior="blocksReveal">
  <div class="container" data-component="blocks:text"><div class="m-block m-block--text">
  <div class="m-block__content"><h3 class="m-block__title">${subheading}</h3></div>
  <div class="m-block__content f-rte f-rte--block"><p>${first}</p><p>${last}</p></div></div></div>
  <div class="container" data-component="blocks:charts:full:1"><div class="m-block m-block--charts">
  <div class="m-chart-block" data-behavior="chart" data-chart-identifier="classrooms-without-electricity-2025"
  data-chart-units="classrooms" data-chart-credit="IEA. Licence: CC BY 4.0" data-chart-csv=";Classrooms\n2025;10">
  <div class="m-chart-block__inner"><header><h3>${chart}</h3><span><a href="${chartPath}">Open</a></span></header>
  <div class="m-chart-block__container" data-chart-container><div class="m-chart-block__placeholder"></div></div></div>
  <div class="m-chart-block__metadata-accordion"><div class="m-accordion-unity--metadata">
  <div class="m-accordion-unity__inner"><h4><button id="notes-123" data-accordion-trigger aria-controls="notes-123-content">Notes</button></h4></div>
  <div id="notes-123-content" data-accordion-item aria-labelledby="notes-123" role="region">
  <div class="m-accordion-unity__inner"><div data-accordion-content><div class="m-accordion-unity__content-body f-rte"><p>${note}</p></div></div></div>
  </div></div></div></div></div></div></div>
  <footer class="g-footer"><nav><a href="/news">Related stories</a></nav><p>Subscribe to our newsletter.</p></footer>
  </main></div></div></body></html>`;
}

function run(html = page(), address = url) {
  return extractArticle(Buffer.from(html), address, linkPublisher(address.href)!.route);
}

function twoCharts() {
  const secondId = "classrooms-with-backup-lighting-2025";
  const secondTitle = "Classrooms with backup lighting, 2025";
  const html = page();
  const start = html.indexOf('<div class="container" data-component="blocks:charts:full:1">');
  const end = html.indexOf('</div>\n  <footer', start);
  const secondChart = html.slice(start, end)
    .replaceAll("classrooms-without-electricity-2025", secondId)
    .replace(chart, secondTitle)
    .replace("2025;10", "2025;7")
    .replaceAll("notes-123", "notes-456");
  return { html: html.slice(0, end) + secondChart + html.slice(end), secondId, secondTitle };
}

describe("IEA commentary extraction", () => {
  it("keeps narrative, exact attribution and a source-matched chart caption", () => {
    expect(run()).toMatchObject({ kind: "whole", original: {
      language: "en", headline, byline, publishedAt: Date.parse(date), sourceUrl: url.href, perex: first,
      paragraphs: [subheading, first, last], captions: [`${chart} (classrooms)\n${note}`], figures: [],
    } });
  });

  it.each([
    ["missing template despite a generic body marker", page().replace('class="m-block-wrapper"', 'itemprop="articleBody"'), "article-template"],
    ["unclosed paragraph", page().replace(`${last}</p>`, last), "article-template"],
    ["truncated document", page().replace("</html>", ""), "partial-extraction"],
    ["unclosed body wrapper", page().replace('</div>\n  <footer', '\n  <footer'), "article-template"],
    ["unrecognized editorial or promotion block", page().replace('<div class="container" data-component="blocks:charts:full:1">',
      '<div class="container" data-component="blocks:newsletter"><p>Promotion</p></div><div class="container" data-component="blocks:charts:full:1">'), "article-template"],
    ["hidden narrative section", page().replace('data-component="blocks:text"', 'hidden data-component="blocks:text"'), "article-template"],
    ["empty required narrative heading", page().replace(subheading, " "), "article-template"],
    ["unexpected unwrapped copy outside the narrative paragraphs", page().replace('<div class="m-block m-block--text">',
      '<div class="m-block m-block--text">Unclassified text.'), "article-template"],
    ["unexpected direct text in main", page().replace('<main class="content" id="content" data-main>',
      '<main class="content" id="content" data-main">An unpublished paragraph.'), "article-template"],
    ["unexpected section after the normal footer", page().replace("</footer>", "</footer><section><p>More reporting.</p></section>"), "article-template"],
    ["unverified related section after the normal footer", page().replace("</footer>",
      '</footer><section class="related-posts"><p>More reporting.</p></section>'), "article-template"],
    ["unexpected text in the after-footer placeholder", page().replace("</footer>", "</footer><div>More reporting.</div>"), "article-template"],
    ["mismatched chart path", page().replace(chartPath, "/data-and-statistics/charts/other"), "article-template"],
    ["misbound chart notes", page().replace('aria-controls="notes-123-content"', 'aria-controls="other-content"'), "article-template"],
    ["unexpected prose in a chart control", page().replace('<div class="m-chart-block__placeholder"></div>',
      '<div class="m-chart-block__placeholder"><p>Important missing narrative.</p></div>'), "article-template"],
    ["direct text in the chart", page().replace('<div class="m-chart-block__inner">',
      'Direct chart text.<div class="m-chart-block__inner">'), "article-template"],
    ["direct text in the chart inner container", page().replace('<div class="m-chart-block__inner">',
      '<div class="m-chart-block__inner">Direct chart inner text.'), "article-template"],
    ["direct text in the chart note body", page().replace('<div class="m-accordion-unity__content-body f-rte">',
      '<div class="m-accordion-unity__content-body f-rte">Direct chart note text.'), "article-template"],
    ["conflicting chart count", page().replace("blocks:charts:full:1", "blocks:charts:full:2"), "article-template"],
    ["conflicting canonical", page().replace(`href="${url.href}"`, 'href="/commentaries/unrelated"'), "article-canonical"],
    ["conflicting structured identity", page().replace(`"url":"${url.href}"`, '"url":"https://www.iea.org/commentaries/unrelated"'), "article-canonical"],
    ["conflicting Open Graph duplicate", page().replace("<head>", '<head><meta property="og:url" content="https://www.iea.org/commentaries/unrelated">'), "article-metadata"],
    ["conflicting HTML title", page().replace(`<title>${headline} - IEA</title>`, "<title>Contradictory report - IEA</title>"), "article-metadata"],
    ["duplicate HTML title", page().replace("</title>", "</title><title>Another report</title>"), "article-metadata"],
    ["conflicting author", page().replace('"name":"Robin Field"', '"name":"Unrelated Writer"'), "article-metadata"],
    ["unlinked byline text", page().replace('</a></span>\n  <span>Commentary', '</a> and Unlinked Writer</span>\n  <span>Commentary'), "article-metadata"],
    ["nested unlinked byline text", page().replace('</a></span>\n  <span>Commentary',
      '</a><span><span>Unlinked Writer, Researcher</span></span></span>\n  <span>Commentary'), "article-metadata"],
    ["extra text within a contributor link", page().replace(`<span>${byline}, Analyst</span>`,
      `<span>${byline}, Analyst</span><span class="ad">Unlinked Writer</span>`), "article-metadata"],
    ["competing chart data file", page().replace('data-chart-csv="', 'data-chart-csvfile="/data/other.csv" data-chart-csv="'), "article-template"],
    ["conflicting chart link label", page().replace(`href="${chartPath}"`, `href="${chartPath}" data-track-eventlabel="Another report"`), "article-template"],
    ["conflicting published timestamp", page().replace(date, "2022-11-12T14:46:38Z"), "article-metadata"],
    ["invalid displayed calendar day", page().replace("12 November 2026", "31 February 2026"), "article-metadata"],
    ["conflicting Open Graph publication metadata", page().replace("<head>", '<head><meta property="article:published_time" content="2022-11-12T14:46:38Z">'), "article-metadata"],
    ["missing source licence", page().replace('"license":"https://creativecommons.org/licenses/by/4.0/",', ""), "article-metadata"],
    ["paywall", page().replace(`<p>${first}`, `<p data-paywall="true">${first}`), "paywall"],
    ["external continuing-access notice", page().replace("</footer>", '<aside>Subscribe to continue reading</aside></footer>'), "partial-extraction"],
    ["next page", page().replace("</head>", '<link rel="next" href="?page=2"></head>'), "partial-extraction"],
  ])("holds on %s", (_, html, reason) => {
    expect(run(html)).toEqual({ kind: "hold", reason });
  });

  it("uses the same accepted narrative for the perex and the first body paragraph", () => {
    const html = page().replace(`<p>${first}`, `<p><span class="ad-slot">Sponsored widget.</span>${first}`);
    expect(run(html)).toMatchObject({ kind: "whole", original: { perex: first, paragraphs: [subheading, first, last] } });
  });

  it("accepts the publisher's empty after-footer placeholder", () => {
    const html = page().replace("</footer>", "</footer><div>\n</div>");
    expect(run(html)).toMatchObject({ kind: "whole", original: { paragraphs: [subheading, first, last] } });
  });

  it("allows linked contributor labels, punctuation, and the publisher's line breaks", () => {
    let html = page().replace('"jobTitle":"Analyst","url":"https://www.iea.org/contributors/robin-field"}',
      '"jobTitle":"Analyst","url":"https://www.iea.org/contributors/robin-field"},' +
      '{"@type":"Person","name":"Sam Brook","jobTitle":"Researcher","url":"https://www.iea.org/contributors/sam-brook"}');
    html = html.replace('</a></span>\n  <span>Commentary',
      '</a>, <br><a href="/contributors/sam-brook"><span>Sam Brook, Researcher</span></a></span>\n  <span>Commentary');
    expect(run(html)).toMatchObject({ kind: "whole", original: { byline: "Robin Field, Sam Brook" } });
  });

  it("accepts distinct chart bindings and holds when a second chart claims the same canonical identity", () => {
    const { html, secondId, secondTitle } = twoCharts();
    expect(run(html)).toMatchObject({ kind: "whole", original: {
      captions: [`${chart} (classrooms)\n${note}`, `${secondTitle} (classrooms)\n${note}`],
    } });
    const reassigned = html.replaceAll(secondId, "classrooms-without-electricity-2025");
    expect(run(reassigned)).toEqual({ kind: "hold", reason: "article-template" });
    expect(run(html.replaceAll("notes-456", "notes-123"))).toEqual({ kind: "hold", reason: "article-template" });
    const duplicateBinding = html.replace("</footer>",
      '<div hidden class="m-chart-block" data-behavior="chart" data-chart-identifier="classrooms-without-electricity-2025"></div></footer>');
    expect(run(duplicateBinding)).toEqual({ kind: "hold", reason: "article-template" });
  });

  it("keeps this extraction off a different origin", () => {
    const otherOrigin = new URL(url.pathname, "https://journal.example.org");
    expect(run(page(otherOrigin), otherOrigin)).toEqual({ kind: "hold", reason: "article-template" });
  });

  it("keeps only the title of the publisher's terminal interactive map", () => {
    const map = '<div class="container" data-component="blocks:freeCode:full"><div class="m-block m-block--code">' +
      '<div class="m-block__content"><div class="m-block__code"><h3>Worldwide nighttime lights, 2013-2025</h3>' +
      '<link rel="stylesheet" href="/map.css"><div id="nighttime-lights-africa">' +
      '<nighttime-lights-africa></nighttime-lights-africa></div><script type="module" src="/map.js"></script></div></div></div></div>';
    const html = page().replace('</div>\n  <footer', map + '</div>\n  <footer');
    expect(run(html)).toMatchObject({ kind: "whole", original: {
      paragraphs: [subheading, first, last], captions: [`${chart} (classrooms)\n${note}`, "Worldwide nighttime lights, 2013-2025"], figures: [],
    } });
    expect(run(html.replace("nighttime-lights-africa", "another-widget"))).toEqual({ kind: "hold", reason: "article-template" });
    const duplicateMap = html.replace("</footer>", '<div id="nighttime-lights-africa"></div></footer>');
    expect(run(duplicateMap)).toEqual({ kind: "hold", reason: "article-template" });
  });
});
