import { readFileSync } from "node:fs";
import { pilots } from "../../../lib/ingestion/sources";

export const period = "2026-11";
export const firstSlot = Date.parse("2026-11-29T20:15:00Z");
export const slotMs = 900_000;
export const deliveryOrigin = "https://delivery.example.org";
export const bucket = "fixture";

export const recordings = [
  ["sciencemag-cz", "2026-11-29T20:14:34.762Z", 15365, "412134baf303b13cd639b9d76f0365c24a4432e99303875e07586f463b6cfb11", 10],
  ["mit-news", "2026-11-29T20:14:37.863Z", 530598, "35e8b4660f32606f082a6b007e19be8108307d119630663035a3dea53a242c56", 50],
  ["upworthy", "2026-11-29T20:14:41.270Z", 153097, "96b25e6d700423fa561ac5d4754f6b3d7dff969ac43323fdc605235a8b7421bd", 10],
  ["reasons-to-be-cheerful", "2026-11-29T20:14:44.410Z", 177295, "b0f4b52c7c570d3b9a0884418a3330ed1efdaa25ff84f059991c45d1cbd0fdd0", 10],
  ["the-optimist-daily", "2026-11-29T20:14:48.517Z", 125692, "3405b7dcf560a7e4ef37ac5908f70acfe5650f51248a33767a1d4a92d1f1c3a6", 10],
] as const;

export const [science, mit, upworthy, reasons, optimist] = pilots;
const czechParagraphs = [
  "Dobrovolníci procházeli lesní cesty a označovali místa, kde se po dešti objevily houby. Svá pozorování ukládali do společné mapy, kterou mohou bezplatně používat návštěvníci lesa.",
  "Místní knihovna uložila tištěnou mapu do studovny a uspořádala setkání s přírodovědci. Další pozorování budou vědci ověřovat společně s obyvateli města během podzimních procházek.",
];
export const englishParagraphs = [
  "Volunteers assembled a telescope in the community garden and left detailed instructions for visitors. A nearby observatory checked the notes the following week.",
  "The library printed the directions and marked moonless evenings on the calendar. Visitors can use the same instructions to repeat the original observations.",
];
export const czechEdition = {
  headline: "Knihovna sestavila komunitní dalekohled",
  perex: "Návštěvníci zahrady mohou pozorovat oblohu podle návodu, který vytiskla místní knihovna.",
  paragraphs: [
    "Dobrovolníci sestavili v komunitní zahradě dalekohled a nechali tam podrobný návod. Nedaleká hvězdárna záznamy následující týden ověřila.",
    "Knihovna vytiskla pokyny a vyznačila v kalendáři bezměsíčné večery. Návštěvníci podle nich mohou zopakovat původní pozorování.",
  ],
  captions: ["Dalekohled v zahradě. Foto: Alex Field"],
};

function story(pilot: typeof pilots[number], route: string, category: string, published: string, headline: string, perex: string) {
  return {
    pilot, url: new URL(route, pilot.source.url).href, category, published, headline, perex,
    image: new URL("t501-" + route.replaceAll("/", "-") + ".png", pilot.imagePaths[0]).href,
  };
}

export const native = story(science, "/t501-lesni-mapa/", "Astronomie", "2026-11-29T09:32:30Z",
  "Dobrovolníci zaznamenali výskyt hub v městském lese", "Otevřená mapa přibližuje výskyt hub na okraji města.");
export const foreign = story(mit, "/2026/t501-library-telescope-1127", "Research", "2026-11-27T10:00:00Z",
  "Library builds a community telescope", "Volunteers recorded how they assembled a new observing tool.");
export const rejected = story(upworthy, "/t501-unsettling-museum-visit/", "People Skills", "2026-11-29T00:43:34Z",
  "An unsettling museum visit", "The visitor recalled an exhibit about distressing events.");
export const incomplete = story(reasons, "/t501-riverside-path/", "Climate + Environment", "2026-11-27T08:00:59Z",
  "Volunteers restore a riverside path", "The reopened towpath links nearby villages.");
export const categoryHold = story(optimist, "/2026/11/t501-newsletter-roundup/", "Miscellaneous", "2026-11-25T16:30:55Z",
  "A weekly newsletter roundup", "The newsletter includes updates for its subscribers.");
export const baseStories = [native, foreign, rejected, incomplete, categoryHold];

export function newMitStory(slug: string, headline: string, perex: string, now: number) {
  return story(mit, "/2026/t501-" + slug + "-1130", "Research", new Date(now).toISOString(), headline, perex);
}

export type Story = ReturnType<typeof story>;

function xmlText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function reducedFeed(story: Story) {
  const shape = readFileSync(new URL("../../ingestion/fixtures/" + story.pilot.source.id + ".xml", import.meta.url), "utf8");
  const originalUrl = /<link>([^<]+)<\/link>/.exec(shape)![1];
  return shape.replaceAll(originalUrl, story.url).replace("Fixture Garden Telescope", xmlText(story.headline))
    .replace("Fixture summary.", xmlText(story.perex))
    .replace(/Sun, 29 Nov 2026 12:00:00 (?:GMT|\+0000)/, new Date(story.published).toUTCString())
    .replace(/(<category[^>]*>)(<!\[CDATA\[)?([^<]*?)(\]\]>)?(<\/category>)/,
      (_match, open, cdataStart, _original, cdataEnd, close) =>
        open + (cdataStart ? cdataStart + story.category + cdataEnd : xmlText(story.category)) + close)
    .replace("https://news.mit.edu/sites/default/files/fixture.jpg", story.image);
}

export function publisherPage(story: Story, defective = false) {
  const isCzech = story.pilot === science;
  const paragraphs = isCzech ? czechParagraphs : story === foreign ? englishParagraphs : [
    story.perex + " Staff recorded the first visit and left a detailed set of instructions for anyone returning to the site.",
    "The team published the schedule and set aside time for new visitors. The organizers plan to return next month to collect more feedback and to compare their notes with earlier records collected at the same sites.",
  ];
  const credit = isCzech ? "Jana Lesná" : "Alex Field";
  const caption = isCzech ? "Lesní cesta. Foto: " + credit : "The instrument in the garden. Photo: " + credit;
  const body = paragraphs.map(p => "<p>" + xmlText(p) + "</p>").join("") +
    `<figure><img src="${story.image}"><figcaption>${caption}</figcaption></figure>`;
  const content = defective || story === incomplete
    ? '<div class="article-text-replace"><p>Subscribe to continue reading</p></div>'
    : isCzech ? `<div class="article-dek">${story.perex}</div><div class="entry">${body}</div>`
      : `<div class="news-article--dek">${story.perex}</div><div class="paragraph--type--content-block-text">${body}</div>`;
  return `<html lang="${story.pilot.publisher.language}"><head>
    <link rel="canonical" href="${story.url}"><meta property="article:published_time" content="${story.published}">
    <meta name="author" content="Testovací autor"></head><body><main><article id="the-post">
    <h1>${story.headline}</h1>${content}</article></main></body></html>`;
}
