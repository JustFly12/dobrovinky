import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.pardubickykraj.cz/aktuality/134754/novy-most-pres-labe-v-recanech-se-otevira-nahradil-sto-let-starou-stavbu";
const radio = "https://www.irozhlas.cz/zivotni-styl/auto/vstupni-brana-do-pamatky-svetoveho-dedictvi-novy-most-pres-labe-otevreli-kone-z_2612031800_dci";
const archive = process.env.DOBROVINKY_T506_PARDUBICKY_KLADRUBY_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact Pardubický kraj bridge notice", () => {
  it("preserves the county's actual opening, funding and remaining works", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("0de7796a909f8c72561757a6755979930406b4b5d7304f1de86c95c0d73601aa");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "cs", headline: "Nový most přes Labe v Řečanech se otevírá. Nahradil sto let starou stavbu",
      byline: undefined, publishedAt: Date.parse("2026-12-03"), figures: [], captions: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, perex } = result.original;
    expect(paragraphs).toHaveLength(12);
    expect(sha256(JSON.stringify(paragraphs))).toBe("6449dfa794ea8a04f25d035b8ee417547d6709891bbb532c8b4897e38f2f0700");
    expect(perex).toBe(paragraphs[0]);
    expect(perex).toContain("režimu předčasného užívání");
    expect(paragraphs[1]).toContain("236 milionů korun včetně DPH");
    expect(paragraphs[1]).toContain("polovinou se na jejím financování podílí Státní fond dopravní infrastruktury");
    expect(paragraphs[5]).toBe("Skoro sto let původní konstrukce");
    expect(paragraphs[6]).toContain("od roku 1926");
    expect(paragraphs[8]).toBe("Technicky náročná stavba");
    expect(paragraphs[11]).toContain("odstranění provizorního přemostění budou pokračovat i v roce 2027");
    expect(paragraphs.join(" ")).not.toMatch(/Hlavní nabídka|První povoz na mostě|3\. listopadu/);
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another local language", '<html lang="cs" >', '<html lang="en" >'],
    ["another date", "(3.12.2026)", "(4.12.2026)"],
    ["another cost", "236 milionů korun", "237 milionů korun"],
    ["other remaining works", "v roce 2027", "v roce 2028"],
    ["a subscription gate", "</body>", '<div class="paywall">Předplaťte si celý článek</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("134754", "134347"), radio])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
