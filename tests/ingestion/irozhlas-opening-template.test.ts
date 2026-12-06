import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const votice = {
  url: "https://www.irozhlas.cz/zpravy-domov/betlem-v-kokosovem-orechu-i-trimetrovy-z-papiru-klaster-ve-voticich-laka-na_2612060840_med",
  path: process.env.DOBROVINKY_T506_IROZHLAS_VOTICE,
  sha: "c2bbf143fa578e213ac61c04e9bf2966e7828095c9aacc6038a481992b9a005b",
  blocksSha: "a8303520831c67f4d470e40425700256eeaf399ef89a60b95f7ab25f8641873e",
  blocks: 11,
  byline: "Věra Hájková",
  headline: "Betlém v kokosovém ořechu i třímetrový z papíru. Klášter ve Voticích láká na vánoční výstavu",
  publishedAt: Date.parse("2026-12-06T08:40:00+01:00"),
  lead: /^Dřevěné, skleněné, paličkované/,
  caption: /Foto: Věra Hájková \| Zdroj: Český rozhlas$/,
};
const cejka = {
  url: "https://www.irozhlas.cz/sport/ostatni-sporty/plavani-mistrovstvi-sveta-kratky-bazen-stribro-cejka-200-metru-znak_2612061200_lbk",
  path: process.env.DOBROVINKY_T506_IROZHLAS_CEJKA,
  sha: "8d663229c68345d998694a925927a7f1baea0a7963f896dc7d6f65f163cd780b",
  blocksSha: "29ff1bef264e1e38198aa995391907e6a0ffca5cd672c6bbda600fad67a81a16",
  blocks: 7,
  byline: "Martin Charvát, lbk, ČTK",
  headline: "Čejka vybojoval na mistrovství světa v krátkém bazénu stříbro. ‚Je to za celý rok práce,‘ říká plavec",
  publishedAt: Date.parse("2026-12-06T12:00:00+01:00"),
  lead: /^Jan Čejka získal/,
  caption: /Foto: Kazimierz Kozuch \| Zdroj: ČTK \/ imago sportfotodienst \/ 400mm\.pl$/,
};
const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

for (const item of [votice, cejka]) {
  it.runIf(!!item.path)("replays every verified reporting block for " + item.headline, () => {
    const bytes = readFileSync(item.path!);
    expect(sha256(bytes)).toBe(item.sha);
    const result = run(bytes, item.url);
    expect(result).toMatchObject({ kind: "whole", original: {
      headline: item.headline, language: "cs", byline: item.byline, publishedAt: item.publishedAt,
      sourceUrl: item.url, perex: expect.stringMatching(item.lead), figures: [],
    } });
    if (result.kind !== "whole") return;
    expect(result.original.paragraphs).toHaveLength(item.blocks);
    expect(sha256(JSON.stringify(result.original.paragraphs))).toBe(item.blocksSha);
    expect(result.original.captions).toEqual([expect.stringMatching(item.caption)]);
    if (item === votice) expect(result.original.paragraphs[7]).toBe("Výrobky místních řemeslníků");
  });
}

describe.runIf(!!votice.path)("the exact iROZHLAS Votice archive", () => {
  it.each([
    ["a conflicting canonical", `rel="canonical" href="${votice.url}"`, `rel="canonical" href="${cejka.url}"`],
    ["a conflicting Open Graph URL", `property="og:url" content="${votice.url}"`, `property="og:url" content="${cejka.url}"`],
    ["a different rendered date", "2026-12-06 08:40", "2026-12-05 08:40"],
    ["an extra canonical", "</head>", `<link rel="canonical" href="${votice.url}"></head>`],
    ["a missing body marker", 'class="b-detail"', 'class="article-body"'],
    ["a shorter body", "Výrobky místních řemeslníků", ""],
    ["extra reporting", "</strong></span></h2><p>", "</strong></span></h2><p>Další zpráva.</p><p>"],
    ["a widget concealing reporting", 'class="b-inline b-inline--left"', 'class="b-inline b-inline--left" hidden'],
    ["a subscriber gate", "</article>", "<form><button>Subscribe to continue reading</button></form></article>"],
    ["a next page", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["an unexplained capture change", "</body>", "<!-- changed snapshot --></body>"],
  ])("holds with %s", (_, from, to) => {
    const html = readFileSync(votice.path!, "utf8");
    expect(html.includes(from)).toBe(true);
    expect(run(html.replace(from, to), votice.url).kind).toBe("hold");
  });

  it.each([cejka.url, votice.url + "?page=2", votice.url.replace("www.irozhlas.cz", "example.org")])(
    "does not transfer the capture to %s",
    address => expect(run(readFileSync(votice.path!), address).kind).toBe("hold"),
  );
});

for (const [fixture, url] of [
  ["DOBROVINKY_T506_IROZHLAS_INTERVIEW", "https://www.irozhlas.cz/sport/ostatni-sporty/plavani-mistrovstvi-sveta-v-kratkem-bazenu-peking-200-metru-znak-cejka-stribro_2612061321_lbk"],
  ["DOBROVINKY_T506_IROZHLAS_AUDIO", "https://plus.rozhlas.cz/evrope-chybeji-kone-ne-jeleni-vedci-nasli-prekvapivy-recept-proti-pozarum-9661087"],
]) {
  const path = process.env[fixture];
  it.runIf(!!path)("does not grant special extraction to " + url, () => {
    expect(run(readFileSync(path!), url).kind).toBe("hold");
  });
}

it("does not accept an unverified media-only snapshot", () => {
  expect(run(`<!doctype html><html lang="cs"><head><link rel="canonical" href="${votice.url}"></head>
    <body><article><h1>Obrázky z výstavy</h1><div class="b-detail"><audio controls></audio></div></article></body></html>`, votice.url).kind)
    .toBe("hold");
});
