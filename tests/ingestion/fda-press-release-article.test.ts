import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.fda.gov/news-events/press-announcements/example-food-label-release";
const headline = "FDA publishes a new food labeling resource";
const first = "The U.S. Food and Drug Administration published a labeling resource for community organizations. The publication explains how to compare the information already printed on commonly used food packages.";
const second = "The guide was developed with feedback from libraries and food education groups. It uses familiar examples and includes an index for finding definitions and related educational materials.";
const boilerplate = "The FDA, an agency within the U.S. Department of Health and Human Services, protects the public health by assuring the safety, effectiveness, and security of human and veterinary drugs, vaccines and other biological products for human use, and medical devices. The agency also is responsible for the safety and security of our nation’s food supply, cosmetics, dietary supplements, radiation-emitting electronic products, and for regulating tobacco products.";

function page(address = url) {
  return `<!DOCTYPE html><html lang="en"><head>
  <link rel="canonical" href="${address}">
  <meta property="og:url" content="${address}">
  <meta property="og:type" content="Article">
  <meta property="og:title" content="${headline}">
  <meta property="og:description" content="An abbreviated social preview.">
  <meta property="og:image" content="https://www.fda.gov/themes/custom/preview/img/FDA-Social-Graphic.png">
  <meta property="article:publisher" content="FDA">
  <meta property="article:published_time" content="Wed, 11/18/2026 - 15:22">
  <meta name="dcterms.issued" content="Wed, 11/18/2026 - 00:00">
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org", "@graph": [{
      "@type": "Article", headline, name: headline, datePublished: "Wed, 11/18/2026 - 15:22",
      author: { "@type": "Organization", name: "Office of the Commissioner" },
      publisher: { "@type": "Organization", name: "FDA" },
    }],
  })}</script>
  </head><body><main><article id="main-content" class="article main-content container-fluid" role="article">
  <header class="row content-header"><section><div>
  <p class="content-type-label text-center">FDA News Release</p>
  <h1 class="content-title text-center">${headline}</h1>
  </div></section></header>
  <aside class="col-md-2" role="complementary"><a href="/news-events/newsroom/press-announcements">More Press Announcements</a></aside>
  <div class="col-md-8" role="main">
    <div class="inset-column"><dl class="lcds-description-list--grid">
    <dt class="cell-1_1">For Immediate Release:</dt>
    <dd class="cell-2_1"><time datetime="2026-11-18T05:00:00Z">November 18, 2026</time></dd>
    </dl></div>
    <p></p><p>${first}</p>
    <p>${second.replace("guide", '<a href="/food/example">guide</a>')}</p>
    <hr><div class="inset-column"><p></p><div class="row"><p><span></span></p>
    <div class="col-sm-6"><p><strong>Media:</strong><br><a href="https://www.hhs.gov/request-for-comment-form/index.html?Agency=FDA">FDA Request for Comment</a><br>202-690-6343</p></div>
    <div class="col-sm-6"><p><strong>Consumer:</strong><br>888-INFO-FDA</p></div>
    <p></p></div></div>
    <p>${boilerplate}</p><p class="text-center">###</p><hr><br>
  </div>
  <aside class="col-md-2" role="complementary"><h2>Content current as of:</h2><p>11/18/2026</p></aside>
  </article></main></body></html>`;
}

function run(html: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(html), canonical, route, { publishedAt: Date.UTC(2020, 0, 1) });
}

describe("FDA press releases", () => {
  it("uses the full visible prose and verified release day", () => {
    expect(run(page())).toEqual({ kind: "whole", original: {
      headline, sourceUrl: url, language: "en", byline: "Office of the Commissioner",
      publishedAt: Date.UTC(2026, 10, 18), perex: first, paragraphs: [first, second], captions: [], figures: [],
    } });
  });

  it.each([
    ["a missing contact container", page().replace('class="inset-column"><p>', 'class="other"><p>')],
    ["extra content beyond the end marker", page().replace("###</p><hr><br>", "###</p><hr><br><p>Additional reporting.</p>")],
    ["extra text inside the contact container", page().replace("888-INFO-FDA", "888-INFO-FDA<br>Additional reporting.")],
    ["changed agency boilerplate", page().replace(boilerplate, "Additional reporting.")],
    ["unexpected media within reporting", page().replace("published a labeling resource", 'published <img src="/media/123"> a labeling resource')],
    ["a hidden reporting paragraph", page().replace(`<p>${first}`, `<p hidden>${first}`)],
    ["reporting in a non-story sibling", page().replace("</article>", "<p>Additional reporting.</p></article>")],
    ["a competing body marker", page().replace("</article>", '<aside><div class="article-body">A different body</div></aside></article>')],
    ["a missing canonical", page().replace(`<link rel="canonical" href="${url}">`, "")],
    ["a competing canonical", page().replace("</head>", `<link rel="canonical" href="${url}"></head>`)],
    ["a competing social URL", page().replace("</head>", '<meta property="og:url" content="https://www.fda.gov/other"></head>')],
    ["publication metadata with a conflicting clock", page().replace('15:22">', '12:00">')],
    ["publication metadata with a conflicting day", page().replace("November 18, 2026", "November 19, 2026")],
    ["publication metadata with a wrong weekday", page().replaceAll("Wed, 11/18", "Thu, 11/18")],
    ["publication metadata with an invalid time", page().replaceAll("15:22", "25:22")],
    ["a conflicting author", page().replace("</head>", '<meta name="author" content="Unrelated Writer"></head>')],
    ["a visible access notice in the footer", page().replace("</body>", "<footer><button>Subscribe to continue reading</button></footer></body>")],
    ["a pagination link", page().replace("</head>", '<link rel="next" href="?page=2"></head>')],
    ["a paywall", page().replace(`<p>${first}`, `<p data-paywall="true">${first}`)],
  ])("holds on %s", (_, html) => {
    expect(run(html).kind).toBe("hold");
  });

  it.each([
    "https://news.example.org/news-events/press-announcements/example-food-label-release",
    "https://www.fda.gov/food/example-food-label-release",
    "https://www.fda.gov/news-events/press-announcements/example-food-label-release?page=2",
  ])("does not grant completeness to the same template at %s", address => {
    expect(run(page(address), address)).toEqual({ kind: "hold", reason: "partial-extraction" });
  });

  it("holds an unfamiliar FDA release layout even with a generic articleBody marker", () => {
    const changed = page().replace('class="col-md-8" role="main"', 'class="article-body" role="main"');
    expect(run(changed).kind).toBe("hold");
  });
});

const archive = process.env.DOBROVINKY_T506_FDA_CAPTURE;
it.runIf(!!archive)("replays the exact saved FDA release and checks the complete narrative digest", () => {
  const bytes = readFileSync(archive!);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe("9c2845bcd9469f5e4b868b3fc3da401e91ddb20106a82068c96cd8e0bf1acc97");
  const sourceUrl = "https://www.fda.gov/news-events/press-announcements/fda-approves-first-drug-treat-neurological-symptoms-type-3-gaucher-disease";
  const result = run(bytes, sourceUrl);
  expect(result.kind).toBe("whole");
  if (result.kind !== "whole") return;
  expect(result.original).toMatchObject({
    sourceUrl, language: "en", publishedAt: Date.UTC(2026, 10, 18),
    byline: "Office of the Commissioner", captions: [], figures: [],
  });
  const { paragraphs, perex } = result.original;
  expect(paragraphs).toHaveLength(6);
  expect(perex).toBe(paragraphs[0]);
  expect(createHash("sha256").update(paragraphs.join("\n")).digest("hex")).toBe("f9af0de35ef60bbc8adac0b75a33dabe73e097a5a1a96c29e7f363b84fb8260a");
});
