import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const origin = "https://www.nps.gov";
const path = "/abcd/learn/news/example-park-release.htm";
const url = origin + path;
const headline = "Park improves access on a favorite trail";
const pageTitle = headline + " - Example National Park (U.S. National Park Service)";
const imagePath = "/abcd/learn/news/images/trail.jpg";
const first = "The park reopened the trail after completing a season of work with volunteers. Crews repaired several bridges and removed obstructions that had made the route difficult to reach on foot.";
const last = "The park is preparing a follow-up visit next spring to check how the drainage works. Staff will collect visitor feedback during the first year and update route information as the work progresses.";
const credit = "NPS photo by Robin Field";
const caption = "The restored section of trail";
const tag = '<div class="TagList"><strong>Tags: </strong><a href="/aboutus/news/news-releases.htm?q=&quot;Trail Work&quot;#fq[]=Date_Released%3A[NOW-20YEARS%20TO%20NOW]">trail work</a></div>';
const rss = '<p><a href="https://www.nps.gov/feeds/getNewsRSS.htm?id=abcd">RSS Feed</a> | <a href="https://www.nps.gov/feeds/rss-help.htm">What is RSS?</a></p>';
const metadata = `<p><strong>News Release Date:</strong> November 19, 2026<br><strong>Contact:</strong>
<a href="/common/utilities/sendmail/sendemail.cfm?o=${"A".repeat(40)}&amp;r=${path}">e-mail us</a><br></p>`;
const figura = `<figure class="nps-news-release__image"><img src="${imagePath}" alt="A trail"><figcaption>${caption}<p class="figcredit">${credit}</p></figcaption></figure>`;

function page(body = `<p>${first}</p><ul><li><p>Repaired the main bridge.</p></li></ul><p>${last}</p>`) {
  return `<html lang="en"><head><title>${pageTitle}</title>
  <meta property="og:url" content="${url}"><meta property="og:type" content="website">
  <meta property="og:title" content="${pageTitle}"><meta property="og:description" content="News release from November 19, 2026">
  <meta property="og:image" content="${origin + imagePath}"></head><body>
  <div class="ColumnMain col-sm-12"><h2 class="super-header">News Release</h2>
  <div class="ContentHeader text-content-size"><h1 class="page-title">${headline}</h1></div>
  <div class="row"><div class="col-sm-12">
  <div class="cs_control CS_Element_Custom">
  ${figura}<div class="usa-prose nps-news-release__body">${metadata}${body}${rss}</div>
  </div><div class="cs_control CS_Element_Schedule"><div id="CS_Element_contentcontainer"></div></div><div class="ContentTags"></div>
  </div></div></div></body></html>`;
}

function run(html: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(html), canonical, route);
}

describe("ordinary NPS announcements", () => {
  it("extracts closed prose and flat bullets, binding the figure caption and separate credit", () => {
    expect(run(page())).toMatchObject({ kind: "whole", original: {
      headline, sourceUrl: url, byline: "National Park Service", publishedAt: Date.UTC(2026, 10, 19), perex: first,
      paragraphs: [first, "Repaired the main bridge.", last], captions: [caption],
      figures: [{ lead: true, url: origin + imagePath, caption, credit, alt: "A trail" }],
    } });
  });

  it("preserves line-separated prose and an inline link without copying the tags", () => {
    expect(run(page(`<strong>Park update.</strong> ${first}<br><br>${last} <a href="/abcd/learn/news/index.htm"><u>Park news</u></a>${tag}`)))
      .toMatchObject({ kind: "whole", original: { paragraphs: ["Park update. " + first, last + " Park news"] } });
  });

  it.each([
    ["a missing terminal RSS footer", page().replace(rss, "")],
    ["a footer for another park", page().replace("id=abcd", "id=else")],
    ["later reporting inside RSS help", page().replace("What is RSS?", "What is RSS? Later reporting.")],
    ["reporting after the RSS footer", page().replace(rss, rss + "<p>Other reporting.</p>")],
    ["a wrong contact release reference", page().replace("&amp;r=" + path, "&amp;r=/abcd/learn/news/other.htm")],
    ["a second contact", page().replace("</a><br></p>", "</a><br><strong>Contact:</strong> Another contact<br></p>")],
    ["an impossible release day", page().replaceAll("November 19, 2026", "November 31, 2026")],
    ["a competing date", page().replace("</head>", '<meta property="article:published_time" content="2026-11-18"></head>')],
    ["a competing Open Graph URL", page().replace("</head>", `<meta name="og:url" content="${url}"></head>`)],
    ["a conflicting canonical", page().replace("</head>", '<link rel="canonical" href="/abcd/learn/news/other.htm"></head>')],
    ["duplicate matching canonicals", page().replace("</head>", `<link rel="canonical" href="${url}"><link rel="canonical" href="${url}"></head>`)],
    ["a hidden reporting paragraph", page().replace(`<p>${first}`, `<p hidden>${first}`)],
    ["an implicitly closed list item", page().replace("</li>", "")],
    ["hidden reporting beside a paragraph inside a bullet", page().replace("</li>", "<p hidden>Other reporting.</p></li>")],
    ["a hidden competing body outside the article column", page().replace("</body>", '<div hidden class="nps-news-release__body">Other reporting.</div></body>')],
    ["reporting beside the release body", page().replace('<div class="ContentTags"></div>', '<div class="ContentTags">More reporting.</div>')],
    ["a mismatched figure source", page().replace(`src="${imagePath}"`, 'src="/abcd/learn/news/images/another.jpg"')],
    ["a competing displayed image source", page().replace(`src="${imagePath}"`, `src="${imagePath}" srcset="/abcd/learn/news/images/another.jpg 1x"`)],
    ["a second caption credit", page().replace("</figcaption>", '<p class="figcredit">Another Photographer</p></figcaption>')],
    ["a teaser in the surrounding page", page().replace("</body>", '<aside><button>Subscribe to continue reading</button></aside></body>')],
    ["a next page", page().replace("</head>", '<link rel="next" href="?page=2"></head>')],
    ["additional content in park tags", page(`${first}<br>${last}${tag.replace("</div>", " More reporting.</div>")}`)],
    ["an unclosed article body", page().replace(rss + "</div>", rss)],
  ])("holds on %s", (_, html) => {
    expect(run(html).kind).toBe("hold");
  });
});

const folder = process.env.DOBROVINKY_T506_NPS_CAPTURE_DIR;
const captures = [
  {
    name: "bullhead", route: "grsm/learn/news/great-smoky-mountains-national-park-reopens-rehabilitated-bullhead-trail.htm",
    html: "453dfab94e0abd1ae560cc1e6a61aea01d47a2ec808a65e6ee763523269ceecc", count: 14,
    body: "eb5edc3eda1f48f0e4f978111d758d62e490503f6e094db6de1b242cc831d20e", publishedAt: Date.UTC(2026, 10, 19),
    credit: "NPS photo by Kenzie Connor", captions: [],
  },
  {
    name: "eagles", route: "chis/learn/news/bald-eagles-continue-recovery-at-channel-islands-national-park.htm",
    html: "ed1820abaf998fb8e0cea51217b8c19e64c753685d3fc126328990f05093a8fd", count: 9,
    body: "3ec28a717282f6e44f9cb0b8faf77b4c6fe20ee31b56ce192a18a0da831a1f1a", publishedAt: Date.UTC(2026, 6, 13),
    credit: "National Park Service", captions: ["Bald eagle chicks on San Miguel Island"],
    perex: "2026 nesting season is latest success in decades-long recovery effort to return national bird to the islands",
  },
];
const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

it.runIf(!!folder).each(captures)("replays the exact NPS archive $name with complete reporting", capture => {
  const bytes = readFileSync(join(folder!, capture.name + ".html"));
  const sourceUrl = origin + "/" + capture.route;
  expect(sha256(bytes)).toBe(capture.html);
  const result = run(bytes, sourceUrl);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl, publishedAt: capture.publishedAt, captions: capture.captions, figures: [{ credit: capture.credit, lead: true }],
  } });
  if (result.kind !== "whole") return;
  expect(result.original.perex).toBe("perex" in capture ? capture.perex : result.original.paragraphs[0]);
  expect(result.original.figures).toHaveLength(1);
  expect(result.original.paragraphs).toHaveLength(capture.count);
  expect(sha256(result.original.paragraphs.join("\n"))).toBe(capture.body);
});

it.runIf(!!folder).each([
  [0, "Great Smoky Mountains National Park Reopens Rehabilitated Bullhead Trail</p>", "Contradictory report headline</p>"],
  [1, "2026 nesting season is latest success", "2026 nesting season was a total failure"],
  [1, "14 breeding pairs", "15 breeding pairs"],
])("holds the exact NPS archive %s with altered deck or deck-bound reporting", (index, before, after) => {
  const capture = captures[index];
  const html = readFileSync(join(folder!, capture.name + ".html"), "utf8");
  expect(html).toContain(before);
  expect(run(html.replace(before, after), origin + "/" + capture.route).kind).toBe("hold");
});

it.runIf(!!folder)("holds the saved Bullhead release when its visible column has a competing headline", () => {
  const capture = captures[0];
  const html = readFileSync(join(folder!, capture.name + ".html"), "utf8");
  const anchor = '<h2 class="super-header">News Release</h2>';
  expect(html).toContain(anchor);
  expect(run(html.replace(anchor, anchor + "<h1>Another release headline</h1>"), origin + "/" + capture.route).kind)
    .toBe("hold");
});

const heldCaptures = [
  ["salt-creek", "deva/learn/news/salt-creek-boardwalk-reopens.htm"],
  ["blue-ridge", "blri/learn/news/multiple-projects-completed-on-blue-ridge-parkway-in-time-for-fall-travel.htm"],
  ["minors-falls", "piro/learn/news/06-26-2026-miners-falls-closure-extended.htm"],
];

it.runIf(!!folder).each(heldCaptures)("holds the unverified NPS layout %s", (file, route) => {
  expect(run(readFileSync(join(folder!, file + ".html")), origin + "/" + route).kind).toBe("hold");
});
