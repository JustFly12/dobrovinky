import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://zpravyzmoravy.cz/balcarka-a-katerinska-jeskyne-nove-otevrou-i-v-zime-prohlidky-se-prizpusobi-netopyrum/";
const archive = process.env.DOBROVINKY_T506_MORAVSKY_KRAS_WINTER_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Moravian Karst winter cave report", () => {
  it("keeps the complete CMS-matching story, seasonal qualifiers and source attribution", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("c797c817035d7dbed579c1f7c7b473804d91f2ea846521750be154d795724654");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "cs", headline: "Balcarka a Kateřinská jeskyně nově otevřou i v zimě. Prohlídky se přizpůsobí netopýrům",
      byline: "ČŠ", publishedAt: Date.parse("2026-12-04T10:28:07Z"), figures: [], captions: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(11);
    expect(sha256(JSON.stringify(paragraphs))).toBe("9d28bd1730bcd47682422771053afc02d77498c7e9c0aab6807693777c71bd7a");
    expect(perex).toBe(paragraphs[0]);
    expect(paragraphs[1]).toContain("Agenturou ochrany přírody a krajiny");
    expect(paragraphs[2]).toContain("kromě pondělí, vánočních svátků a Nového roku");
    expect(paragraphs[4]).toContain("od prosince do konce února");
    expect(paragraphs[4]).toContain("s baterkami místo elektrického osvětlení");
    expect(paragraphs[5]).toContain("místa se zimujícími netopýry");
    expect(paragraphs[5]).toContain("přibližně 45 minut");
    expect(paragraphs[10]).toBe("autor: ČŠ, zdroj a foto: Správa jeskyní ČR");
    expect(paragraphs.join(" ")).not.toMatch(/Doporučujeme|Napište komentář/);
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another publication date", "2026-12-04T10:28:07+00:00", "2026-12-05T10:28:07+00:00"],
    ["another schema count", '"wordCount":472', '"wordCount":318'],
    ["another closing boundary", "od prosince do konce února", "od prosince do konce března"],
    ["an omitted protection condition", "místa se zimujícími netopýry", "celou trasu včetně zimovišť"],
    ["a removed agency credit", "zdroj a foto: Správa jeskyní ČR", "zdroj a foto: jiná instituce"],
    ["a subscription gate", "</body>", '<div class="paywall">Předplaťte si celý článek</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("netopyrum", "navstevnikum")])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
