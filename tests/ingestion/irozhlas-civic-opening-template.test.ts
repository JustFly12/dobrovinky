import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const cases = [
  {
    id: "kraliky", url: "https://www.irozhlas.cz/zpravy-domov/prispeli-jednotlivci-firmy-i-obce-na-kralickem-klastere-skoncily-venkovni-opravy_2612040635_brz",
    headline: "Přispěli jednotlivci, firmy i obce. Na králickém klášteře skončily venkovní opravy za 80 milionů",
    byline: "Barbora Soukupová", date: "2026-12-04T06:35:00+01:00", lead: "za víc než 80 milionů korun",
    sha: "a27edda625577716841dbaa12ce771f4de5d5a8670365f467df654ad39859f2e",
    paragraphs: 5, bodySha: "2761c62dd4d1c0854f1b60c61f4d0574de8e66ee0da773df3951083f9e5e9515",
    captions: 2, captionSha: "4f266023c795c3f29f1678ff336fd0161d9549835e64fc1b2a9e568896fc1fb3",
    phrases: ["4800 metrů střech", "má nově připravenou studii", "pokusí získat dotace"],
  },
  {
    id: "kaplice", url: "https://www.irozhlas.cz/zivotni-styl/spolecnost/strelba-na-branku-rychlobaleni-darku-i-noseni-plysaku-kaplicti-studenti_2612031342_raf",
    headline: "Střelba na branku, rychlobalení dárků i nošení plyšáků. Kapličtí studenti uspořádali hry pro seniory",
    byline: "Eliška Kotlínová, raf", date: "2026-12-03T13:42:00+01:00", lead: "uspořádali ve spolupráci s Českým červeným křížem",
    sha: "68093b90138aa9d35fc383d4a36c328b0ca1d1ea03a99109d1a7769d02dd2483",
    paragraphs: 7, bodySha: "631b10d916d0e4a327353edc961b0af8895595449adeb0732fe2eb2fa96474bd",
    captions: 1, captionSha: "03b54292c1dce458f760b190cfff33c8ef670b3a3e8567218b1f16617de84c5e",
    phrases: ["Zastávek je po kaplické tělocvičně celkem osm", "Mezi generacemi", "nyní plánují ve městě pořádat"],
  },
  {
    id: "velehrad", url: "https://www.irozhlas.cz/zpravy-domov/pusobi-jako-obyvak-z-vystavniho-salu-ve-velehrade-je-knihovna-a-lekarske_2612031514_raf",
    headline: "‚Působí to jako obývák.‘ Z výstavního sálu je knihovna, nově tu ordinuje i praktický lékař a zubařka",
    byline: "Michal Sladký", date: "2026-12-03T15:14:00+01:00", lead: "slavnostně znovuotevírá své turistické centrum",
    sha: "44c08a2ebd1c9060d82a5d803d8458fbcd8772204eb6eff427c6bcd7e15ed174",
    paragraphs: 9, bodySha: "a88aceca59450300b2982d5869b665264f040d4ff3ec163ae4db3eb6a4005e38",
    captions: 1, captionSha: "7c8353925af760fdcba2c9c10c886936b7c48d6b35b5e35bfcd093aacd12128e",
    phrases: ["Ordinace", "řemeslníci dokončují ordinace pro lékaře", "by oba lékaři měli začít ordinovat na začátku příštího roku"],
  },
  {
    id: "kladruby", url: "https://www.irozhlas.cz/zivotni-styl/auto/vstupni-brana-do-pamatky-svetoveho-dedictvi-novy-most-pres-labe-otevreli-kone-z_2612031800_dci",
    headline: "‚Vstupní brána do památky světového dědictví.‘ Nový most přes Labe otevřeli koně z nedalekých Kladrub",
    byline: "Ondřej Wolf", date: "2026-12-03T18:00:00+01:00", lead: "za čtvrt miliardy korun",
    sha: "d65041e26f479ce3351d3aa82bdaa229f86f29ec666218ee260e0488a130670c",
    paragraphs: 9, bodySha: "498e3ff437092d6861af748d91c3f84d71fdeca6de5cbefb54433ffe981f1644",
    captions: 1, captionSha: "d7bca68f538cb872473ba211e7b6b45c703aa5fa7689ac7e07899e54efe91935",
    phrases: ["stavba v režimu předčasného užívání", "nejsou ještě dodělány všechny práce", "236 milionů korun"],
  },
] as const;
const dir = process.env.DOBROVINKY_T506_IROZHLAS_CIVIC_CAPTURE_DIR;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!dir)("exact iROZHLAS civic archives", () => {
  it.each(cases)("preserves all text and caption evidence for $id", item => {
    const bytes = readFileSync(`${dir}/${item.id}.html`);
    expect(sha256(bytes)).toBe(item.sha);
    const result = run(bytes, item.url);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: item.url, language: "cs", headline: item.headline, byline: item.byline,
      publishedAt: Date.parse(item.date), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(item.paragraphs);
    expect(sha256(JSON.stringify(paragraphs))).toBe(item.bodySha);
    expect(captions).toHaveLength(item.captions);
    expect(sha256(JSON.stringify(captions))).toBe(item.captionSha);
    expect(perex).toContain(item.lead);
    for (const phrase of item.phrases) expect(paragraphs.some(text => text.includes(phrase))).toBe(true);
  });

  it.each(cases)("rejects changed or transferred archives for $id", item => {
    const raw = readFileSync(`${dir}/${item.id}.html`, "utf8");
    const noise = [
      ["</head>", `<link rel="canonical" href="${item.url}"></head>`],
      ["</head>", '<link rel="next" href="?page=2"></head>'],
      ["</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
      ['class="b-detail"', 'class="article-body"'],
      ['class="b-inline b-inline--left"', 'class="b-inline b-inline--left" hidden'],
      [item.byline.split(", ")[0], "Jiný autor"],
      [item.date.slice(0, 16).replace("T", " "), "2026-12-05 13:15"],
    ];
    for (const [from, to] of noise) {
      expect(raw.includes(from)).toBe(true);
      expect(run(raw.replace(from, to), item.url).kind).toBe("hold");
    }
    for (const sibling of cases.filter(other => other !== item)) expect(run(raw, sibling.url).kind).toBe("hold");
    expect(run(raw, item.url + "?page=2").kind).toBe("hold");
  });

  it("rejects a suppressed in-body credit and a substitute gallery capsule", () => {
    const [kraliky, kaplice] = cases;
    const monastery = readFileSync(`${dir}/${kraliky.id}.html`, "utf8");
    const games = readFileSync(`${dir}/${kaplice.id}.html`, "utf8");
    const inlineCredit = "Klášter má novou střechu, kvůli špatnému stavu ji potřeboval už nějakou dobu";
    expect(monastery.includes(inlineCredit)).toBe(true);
    expect(run(monastery.replace(inlineCredit, "Neověřený popisek"), kraliky.url).kind).toBe("hold");
    expect(games.includes("Další fotografie (4)")).toBe(true);
    expect(run(games.replace("Další fotografie (4)", "Neověřená další reportáž"), kaplice.url).kind).toBe("hold");
  });
});
