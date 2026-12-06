import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const base = "https://www.doc.govt.nz/news/media-releases/2026-media-releases/";
const title = "Volunteer work expands a public garden";
const intro = "Volunteers have finished preparing the new garden area for spring.";
const first = "The park started a public garden in an unused courtyard. Volunteers cleared hard surfaces and repaired the surrounding drainage before opening the planting area to neighborhood organizations.";
const second = "The work created space for different plants and a covered seating area. Staff will use the expanded garden to host small classes and make tools available to people tending the shared beds.";
const background = "The garden was first opened in June.";
const bullets = `<h2>Background information</h2><ul><li>${background}</li><li>Volunteers also maintain the path.</li></ul>`;
const textBlock = `<div class="block textblock"><h2>Background info</h2><p>${background}</p></div>`;
const promotion = '<div class="block abntileblock"><div><abn-page-tile button-1-text="ALWAYS BE NATURING" button-1-url="/always-be-naturing/#CTA-buttonClick">' +
  '<template #tag=""></template><template #title=""><h2 class="abn-h4">NATURE LOOKS DIFFERENT FROM HERE</h2>' +
  '<p class="abn-p">Nature isn’t scenery. Nature is a society that we rely on for everything, every day. It’s behind our identity and our way of life.</p>' +
  '</template></abn-page-tile></div></div>';
const contact = '<h2>Contact</h2><div><div class="block textblock"><p><strong>For media enquiries contact:</strong></p><p>Email: <a href="mailto:media@doc.govt.nz">media@doc.govt.nz</a></p></div></div>';
const source = '<span>Source: DOC volunteers</span>';
const mixed = `<div>${textBlock}${promotion}</div>`;

function page(end: string, slug = "garden-improvements/") {
  return `<html lang="en-NZ"><head>
    <meta property="og:url" content="${base + slug}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${intro}">
    <meta property="og:type" content="article">
  </head><body><doc-page-title id="main-heading">${title}</doc-page-title><main>
    <doc-introduction-text>${intro}</doc-introduction-text>
    <doc-content-box type="main-content"><div class="pagedoc">
    <p><span>Date: 30 November 2026</span>${source}</p>
    <p>${first}</p><p>${second}</p>${end}${contact}
    </div></doc-content-box></main></body></html>`;
}

function run(html: string | Buffer, slug = "garden-improvements/") {
  const { canonical, route } = linkPublisher(base + slug)!;
  return extractArticle(Buffer.from(html), canonical, route);
}

describe("DOC release coverage", () => {
  it("recognizes the formal amount-bearing DOC slug", () => {
    expect(run(page("", "new-$8m-boardwalk/"), "new-$8m-boardwalk/")).toMatchObject({
      kind: "whole", original: { sourceUrl: base + "new-$8m-boardwalk/", paragraphs: [first, second] },
    });
  });

  it("keeps the complete background list and its heading in order", () => {
    expect(run(page(bullets))).toMatchObject({ kind: "whole", original: {
      headline: title, perex: intro, byline: "DOC volunteers", publishedAt: Date.UTC(2026, 10, 30),
      paragraphs: [first, second, "Background information", background, "Volunteers also maintain the path."],
    } });
  });

  it("keeps reporting next to the publisher's campaign tile", () => {
    expect(run(page(mixed))).toMatchObject({ kind: "whole", original: {
      paragraphs: [first, second, "Background info", background],
    } });
  });

  it.each([
    ["a list without its background label", bullets.replace("<h2>Background information</h2>", "")],
    ["a competing background heading before the wrapper", "<h3>BACKGROUND&nbsp;INFORMATION:</h3>" + mixed],
    ["a list with an implicitly closed item", bullets.replace("</li>", "")],
    ["a nested list", bullets.replace(`${background}</li>`, `${background}<ul><li>Nested detail</li></ul></li>`)],
    ["a metadata label inside an item", bullets.replace(background, "Source: A different author")],
    ["an extra hidden competing item", bullets.replace("<ul>", "<ul><li hidden>Source: A different author</li>")],
    ["a second body alongside the background panel", mixed.replace("</h2>", '</h2><div class="article-body">A different body</div>')],
    ["more reporting nested in the campaign tile", mixed.replace("<abn-page-tile", "<p>Other reporting.</p><abn-page-tile")],
    ["reporting inserted into a recognized campaign template", mixed.replace("</template></abn-page-tile>", "<p>Other reporting.</p></template></abn-page-tile>")],
    ["a duplicate campaign title template", mixed.replace("</abn-page-tile>", '<template #title=""><h2>Another title</h2></template></abn-page-tile>')],
    ["a duplicate campaign tag in a standalone tile", bullets + `<div>${promotion.replace("</abn-page-tile>", '<template #tag="">Other reporting.</template></abn-page-tile>')}</div>`],
    ["a different promotion beside the background", mixed.replace("/always-be-naturing/#CTA-buttonClick", "/different/")],
    ["a truncated wrapped paragraph", mixed.replace(`${background}</p>`, background)],
    ["a new paragraph after the background wrapper", mixed + "<p>Another paragraph outside the bounded section.</p>"],
    ["continuation", mixed.replace(background, "Read the rest of this article on the next page.")],
  ])("holds on %s", (_, end) => {
    expect(run(page(end)).kind).toBe("hold");
  });

  it("rejects another use of the dollar sign in a slug", () => {
    expect(run(page("", "new-$copy/"), "new-$copy/").kind).toBe("hold");
  });

  it("holds if later reporting might be hidden by the recognized contact tail", () => {
    const changed = page(bullets).replace(contact, contact.replace("</div>", "<p>Further reporting.</p></div>"));
    expect(run(changed).kind).toBe("hold");
  });

  it("holds if the new body variant has an unrecognized hidden sibling", () => {
    const changed = page(bullets).replace(bullets, '<p hidden>Unverified omitted reporting.</p>' + bullets);
    expect(run(changed).kind).toBe("hold");
  });
});

const folder = process.env.DOBROVINKY_T506_DOC_CAPTURE_DIR;
const captures = [
  {
    path: "additional/hub-stock/waipoua-boardwalk.html", slug: "new-$8m-boardwalk-experience-opens-in-waipoua-forest/",
    headline: "New $8m boardwalk experience opens in Waipoua Forest", publishedAt: Date.UTC(2026, 10, 30), byline: undefined,
    html: "93ef669b1aac966f8a71f3fdf45478471016b64b44abe683967d9b55b9643170", count: 16,
    body: "40d078139a38990d9d520e19876ce78051bdba7bada92debfa8d59cf5079bdb9",
  },
  {
    path: "additional/hub-stock/onetahua-takahe.html", slug: "new-takahe-chick-a-boost-for-conservation-at-onetahuafarewell-spit/",
    headline: "New takahē chick a boost for conservation at Onetahua/Farewell Spit", publishedAt: Date.UTC(2026, 10, 18),
    byline: "Department of Conservation and Onetahua Restoration Project",
    html: "1f855922ccad81c52125dd60144fa2abf9796179f6b8fb39c510dd1696c57c21", count: 26,
    body: "278a5cc618cbf54a37d73b50ae912d85127868ada428ca2da64dae0804487ca5",
  },
  {
    path: "direct/fresh-stock/kakapo-source.html", slug: "kakapo-population-reaches-new-milestone/",
    headline: "Kākāpō population reaches new milestone", publishedAt: Date.UTC(2026, 8, 1), byline: undefined,
    html: "a554d29528f0709f48b796b4b1c476b14ff29918d200318e40c52d2d93e3a358", count: 22,
    body: "2e2d2a0aa60c5dfeb4cf2ca5473aca534b310e92216e2acf6c72b2d4de8cf07f",
  },
];
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

it.runIf(!!folder).each(captures)("replays the exact DOC release $slug", capture => {
  const html = readFileSync(join(folder!, capture.path));
  expect(sha256(html)).toBe(capture.html);
  const result = run(html, capture.slug);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: base + capture.slug, language: "en", byline: capture.byline, headline: capture.headline, publishedAt: capture.publishedAt,
  } });
  if (result.kind !== "whole") return;
  expect(result.original.paragraphs).toHaveLength(capture.count);
  expect(sha256(result.original.paragraphs.join("\n"))).toBe(capture.body);
});

it.runIf(!!folder)("holds the saved Onetahua release with a duplicated background heading", () => {
  const capture = captures[1];
  const html = readFileSync(join(folder!, capture.path), "utf8");
  const heading = "<h2>Background information</h2>";
  expect(html.split(heading)).toHaveLength(2);
  expect(run(html.replace(heading, heading + heading), capture.slug).kind).toBe("hold");
});
