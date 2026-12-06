import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.regionvysocina.cz/zpravodajstvi/stanice-pavlov-otevrela-nove-rehabilitac-308652/";
const prahaUrl = "https://www.regionpraha.cz/zpravodajstvi/ceske-loutkarstvi-ma-svetovy-vyznam-vys-309106/";
const archive = process.env.DOBROVINKY_T506_REGIONVYSOCINA_CAPTURE;
const praha = process.env.DOBROVINKY_T506_REGIONPRAHA_CAPTURE;
const headline = "Stanice Pavlov otevřela nové rehabilitační centrum. Kapacita vzroste až na 6 000 zvířat ročně";
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

it.runIf(!!archive)("retains the complete Pavlov report with its staged opening and future capacity", () => {
  const bytes = readFileSync(archive!);
  expect(sha256(bytes)).toBe("4a6351ff079cf842958a3ece858b6b6b32e00ad43b574f1bd93c99013550c68f");
  const result = run(bytes);
  expect(result).toMatchObject({ kind: "whole", original: {
    sourceUrl: url, language: "cs", byline: "Michaela Prokopová", headline,
    perex: expect.stringMatching(/^Záchranná stanice Pavlov na Havlíčkobrodsku otevřela nový Pavilon Aleše Tomana/),
    publishedAt: Date.parse("2026-11-25T08:36:00+01:00"), figures: [], captions: [],
  } });
  if (result.kind !== "whole") return;
  const { paragraphs } = result.original;
  expect(paragraphs).toHaveLength(20);
  expect(sha256(JSON.stringify(paragraphs))).toBe("5801983eaa95054217e6f7cc26a0a9a502644f461870a58107df5f363f57f30e");
  expect(paragraphs[0]).toContain("16 specializovaných voliér");
  expect(paragraphs[1]).toMatch(/přibližně 2 000 zvířat ročně.*může její kapacita vzrůst až na 6 000 zvířat za rok/);
  expect(paragraphs[1]).toMatch(/21\. listopadu 2026.*plný provoz plánuje od začátku jarní sezony 2027/);
  expect(paragraphs.at(-2)).toContain("ještě nebyla schváleným příspěvkem");
  expect(paragraphs.at(-1)).toMatch(/navštívily přibližně dvě stovky lidí/);
});

describe.runIf(!!archive)("the bounded Region Vysočina response", () => {
  it.each([
    ["a competing canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["a changed headline", `<h1>${headline}`, "<h1>Nový titulek"],
    ["a mismatched date", 'datetime="2026-11-25T08:36:00+01:00"', 'datetime="2026-11-21T08:36:00+01:00"'],
    ["a changed author", '>Michaela Prokopov&#225;</a>', '>Jiná autorka</a>'],
    ["capacity rewritten as the observed count", "může její kapacita vzrůst až na 6 000 zvířat za rok", "již každoročně ošetřuje 6 000 zvířat"],
    ["an added visitor box", '<div class="content_detail">', '<div class="content_detail"><div class="alert alert-secondary"><h3>Informace</h3><ul><li>Nová informace.</li></ul></div>'],
    ["a hidden report region", '<div class="content_detail">', '<div class="content_detail" aria-hidden="true">'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
    ["a subscription gate", "</body>", '<div class="paywall">Celý článek pouze pro předplatitele</div></body>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("308652", "308653"), prahaUrl])(
    "does not transfer the capture to %s", address => expect(run(readFileSync(archive!), address).kind).toBe("hold"),
  );
});

it.runIf(!!praha)("rejects the same publisher template from the different verified archive at the Pavlov route", () => {
  expect(run(readFileSync(praha!)).kind).toBe("hold");
});

const others = [
  [process.env.DOBROVINKY_T506_REGIONVYSOCINA_IDNES_CAPTURE,
    "https://www.idnes.cz/jihlava/zpravy/zachranna-stanice-pavlov-zvirata-voliera-zazemi-otevreni-projekt-stavba-vysocina.A261123_987792_jihlava-zpravy_mv",
    "458eaf0f841deeaed3a77a8fb0705ca28d83dfdce0edac2de2f856efb1df35ca", "html-encoding"],
  [process.env.DOBROVINKY_T506_REGIONVYSOCINA_SVETELSKO_CAPTURE,
    "https://www.isvetelsko.cz/2026/11/v-pavlove-slavnostne-otevreli-moderni.html",
    "e9f02c4360ac6436aed48b61b212fa368daf702fee6d005431d504e58d0efd75", "article-canonical"],
] as const;

for (const [file, address, digest, reason] of others) {
  it.runIf(!!file)(`keeps the existing hold for ${address}`, () => {
    const bytes = readFileSync(file!);
    expect(sha256(bytes)).toBe(digest);
    expect(run(bytes, address)).toEqual({ kind: "hold", reason });
    expect(run(bytes).kind).toBe("hold");
  });
}
