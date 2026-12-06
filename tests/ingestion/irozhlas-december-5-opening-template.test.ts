import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const base = "https://www.irozhlas.cz";
const sculptureUrl = base + "/zpravy-domov/z-vanocniho-stromu-vyrezal-certa-a-andela-petronel-a-urias-ozdobi-adventni_2612050800_med";
const jilekUrl = base + "/sport/ostatni-sporty/svetovy-rekord-a-triumf-rychlobruslar-jilek-v-heerenveenu-zazaril-v-zavode-na-10_2612051602_rej";
const archive = process.env.DOBROVINKY_T506_IROZHLAS_DECEMBER_5_CAPTURE_ROOT;
const sculpture = "terra-late-stock/czech-dec06/sculpture.html";
const jilek = "hub-jilek/jilek.html";
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address: string) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact December 5 iROZHLAS reports", () => {
  it("preserves the full sculpture report and two credited photo positions without a terminal Regions banner", () => {
    const bytes = readFileSync(join(archive!, sculpture));
    expect(sha256(bytes)).toBe("0c3e7af2ffc5c00fbabd4b2c3466e7893a1e4b39af822a1a7887e43f9fad152e");
    const result = run(bytes, sculptureUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: sculptureUrl, language: "cs", byline: "Jitka Cibulová Vokatá", figures: [],
      headline: "Z vánočního stromu vyřezal čerta a anděla. Petronel a Uriáš ozdobí adventní městečko v Budějovicích",
      publishedAt: Date.parse("2026-12-05T08:00:00+01:00"),
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex, captions } = result.original;
    expect(paragraphs).toHaveLength(11);
    expect(sha256(JSON.stringify(paragraphs))).toBe("fd7df55570a7707a61f8e32a4c08647ab7668311dfe5e67a41b05dd431afb22b");
    expect(sha256(JSON.stringify(captions))).toBe("4c2a47d83b501943bb61ff606df40bc6e3a5acd87086626f1368b0e654ff5445");
    expect(captions).toHaveLength(2);
    expect(perex).toContain("Dřevěné sochy v sobotu představí veřejnosti jejich autor Jiří Nekola.");
    expect(paragraphs[6]).toBe("Pokračování loňské tradice");
    expect(paragraphs.at(-1)).toContain("Zůstanou tam až do 6. ledna.");
    expect(paragraphs.join(" ")).not.toMatch(/Setkávárnu|00:00 \/ 00:00/);
  });

  it("preserves the complete Jílek reporting and all four results blocks", () => {
    const bytes = readFileSync(join(archive!, jilek));
    expect(sha256(bytes)).toBe("6cbbcd02c07d8fe8d6aa62b0aaf64ea4c5e2ac5ea1ec1cacd8ad80ac07903169");
    const result = run(bytes, jilekUrl);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: jilekUrl, language: "cs", byline: "pka, ČTK", figures: [],
      headline: "Světový rekord a triumf. Rychlobruslař Jílek v Heerenveenu zazářil v závodě na 10 000 metrů",
      publishedAt: Date.parse("2026-12-05T16:02:00+01:00"), captions: ["Metoděj Jílek (archivní foto) | Zdroj: Profimedia"],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(12);
    expect(sha256(JSON.stringify(paragraphs))).toBe("658be983ad9ab4329c254004bf2a6b9c11fb8a6e952847c657c7bdb987598620");
    expect(perex).toContain("12:23,47");
    expect(paragraphs[4]).toBe("Plná hala a gratulace od prezidenta");
    expect(paragraphs[10]).toContain("12:23,47 - světový rekord");
    expect(paragraphs[10]).toContain("31. Procházka");
    expect(paragraphs[11]).toContain("1. Jílek 270, 2. Eitrem (Nor.) 227");
    expect(paragraphs.filter(text => text.includes("Jen tak dál!"))).toHaveLength(1);
    expect(paragraphs.join(" ")).not.toMatch(/Zobrazit příspěvek na Instagramu|Sdílet na Facebooku/);
  });

  it.each([
    [sculpture, sculptureUrl, ["2026-12-05 08:00", "Pokračování loňské tradice", "Zůstanou tam až do 6. ledna."]],
    [jilek, jilekUrl, ["2026-12-05 16:02", "14:00,49.", "Procházka (ČR)"]],
  ])("holds changed or transferred bytes for %s", (file, url, witnesses) => {
    const raw = readFileSync(join(archive!, file), "utf8");
    for (const phrase of witnesses) {
      expect(raw.includes(phrase)).toBe(true);
      expect(run(raw.replace(phrase, "Změněná zpráva"), url).kind).toBe("hold");
    }
    for (const injection of [
      `<link rel="canonical" href="${url}">`,
      '<link rel="next" href="?page=2">',
    ]) expect(run(raw.replace("</head>", injection + "</head>"), url).kind).toBe("hold");
    expect(run(raw.replace("</body>", '<div class="paywall">Subscribe to continue reading</div></body>'), url).kind).toBe("hold");
    expect(run(raw, url === sculptureUrl ? jilekUrl : sculptureUrl).kind).toBe("hold");
    expect(run(raw, url + "?page=2").kind).toBe("hold");
  });
});

const civicArchive = process.env.DOBROVINKY_T506_IROZHLAS_CIVIC_CAPTURE_DIR;
it.runIf(!!civicArchive)("holds when a prior civic archive loses its required Regions banner", () => {
  const prior = base + "/zpravy-domov/prispeli-jednotlivci-firmy-i-obce-na-kralickem-klastere-skoncily-venkovni-opravy_2612040635_brz";
  const raw = readFileSync(join(civicArchive!, "kraliky.html"), "utf8");
  const banner = /<a\b[^>]*href="https:\/\/www\.irozhlas\.cz\/regiony"[^>]*>[\s\S]*?<\/a>/u;
  expect(raw).toMatch(banner);
  expect(run(raw, prior).kind).toBe("whole");
  expect(run(raw.replace(banner, ""), prior).kind).toBe("hold");
});
