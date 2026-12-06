import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../../lib/ingestion/article";
import { linkPublisher } from "../../lib/ingestion/sources";

const url = "https://www.pv-magazine.com/2026/11/28/germanys-solar-generation-tops-100-twh-in-2026/";
const german = "https://www.pv-magazine.de/2026/11/27/neuer-photovoltaik-erzeugungsrekord-von-100-terawattstunden-solarstrom-erreicht/";
const archive = process.env.DOBROVINKY_T506_PV_MAGAZINE_CAPTURE;
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function run(bytes: string | Buffer, address = url) {
  const { canonical, route } = linkPublisher(address)!;
  return extractArticle(Buffer.from(bytes), canonical, route);
}

describe.runIf(!!archive)("the exact pv magazine German solar output report", () => {
  it("keeps seven reporting paragraphs, the original attribution and the private chart credit", () => {
    const bytes = readFileSync(archive!);
    expect(sha256(bytes)).toBe("7cae13a38af99ec5744ac6a7e801073ba880c13732e58b5d3e40161597157cdc");
    const result = run(bytes);
    expect(result).toMatchObject({ kind: "whole", original: {
      sourceUrl: url, language: "en", headline: "Germany’s solar generation tops 100 TWh in 2026",
      byline: "Sandra Enkhardt", publishedAt: Date.parse("2026-11-28T08:00:00Z"), figures: [],
    } });
    if (result.kind !== "whole") return;
    const { paragraphs, captions, perex } = result.original;
    expect(paragraphs).toHaveLength(8);
    expect(sha256(JSON.stringify(paragraphs))).toBe("225e470f972f11b25eac841b7adce239329d8619fbc614ea249556d52d99f350");
    expect(paragraphs[1]).toContain("100.2 TWh of solar generation by the morning of Nov. 27");
    expect(paragraphs[2]).toContain("Self-consumption accounted for a further 16.9 TWh");
    expect(paragraphs[7]).toBe("From pv magazine Deutschland");
    expect(captions).toEqual(["Image: Energy-Charts, Fraunhofer ISE"]);
    expect(perex).toMatch(/^PV systems in Germany have generated more than 100 TWh/);
    expect(paragraphs.join(" ")).not.toMatch(/copyright|please login|winter issue/i);
  });

  it.each([
    ["another canonical", "</head>", `<link rel="canonical" href="${url}"></head>`],
    ["another schema editor", "Brian Publicover", "Another Editor"],
    ["another visible reporter", "Sandra Enkhardt", "Another Reporter"],
    ["another published instant", "2026-11-28T08:00:00+00:00", "2026-11-28T07:00:00+00:00"],
    ["another generation figure", "100.2 TWh of solar generation", "110.2 TWh of solar generation"],
    ["a removed rights notice", "This content is protected by copyright", "This report is freely reusable"],
    ["a subscription gate", "</body>", '<div class="paywall">Subscribe to read the rest</div></body>'],
    ["a continuation", "</head>", '<link rel="next" href="?page=2"></head>'],
  ])("holds with %s", (_, from, to) => {
    const raw = readFileSync(archive!, "utf8");
    expect(raw.includes(from)).toBe(true);
    expect(run(raw.replace(from, to)).kind).toBe("hold");
  });

  it.each([url + "?page=2", url.replace("tops-100", "tops-110"), german])("does not transfer the response to %s", address => {
    expect(run(readFileSync(archive!), address).kind).toBe("hold");
  });
});
