import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { extractJokePage } from "../../worker/jokes/adapters";
import { identifyJoke, areNearJokes } from "../../lib/jokes/identity";
import { compileRotation, sequenceIndex, createChangedRotation, jokesForSlots } from "../../lib/jokes/rotation";

describe("source HTML collection", () => {
  it("decodes Latin-2 Czech, preserves a break, and omits linked excerpts", () => {
    const bytes = Buffer.concat([
      Buffer.from('<div class="vt">P'),
      Buffer.from([0xf8, 0x69, 0xb9, 0x65]),
      Buffer.from("l&nbsp;tady.<br>"),
      Buffer.from('Dal'),
      Buffer.from([0xb9, 0xed]),
      Buffer.from('</div><div class="vt">Ukazka <a href="/detail">vice</a></div>'),
    ]);
    expect(extractJokePage("yin", "https://vtipy.yin.cz/pro-deti/", bytes)).toMatchObject([
      { text: "Přišel tady.\nDalší", externalId: null, ordinal: 1, attributionUrl: "https://vtipy.yin.cz/pro-deti/" },
    ]);
  });

  it("keeps the Alík card anchored to the listing and omits its separate explanation", () => {
    const html = '<div class="vtip" id="cislo-8" data-link="/v/8"><div class="vtip-text">Fixture.</div><div class="vtip-vysvetlivka"><div class="vtip-text">Explanation.</div></div></div>';
    expect(extractJokePage("alik", "https://www.alik.cz/v/kratke", Buffer.from(html))).toMatchObject([
      { text: "Fixture.", externalId: "https://www.alik.cz/v/8", attributionUrl: "https://www.alik.cz/v/kratke#cislo-8" },
    ]);
  });

  it("omits Alík cards that depend on nested script or style", () => {
    const html = '<div class="vtip" data-link="/v/1"><div class="vtip-text">Incomplete <script>requireReplacement()</script></div></div>';
    expect(extractJokePage("alik", "https://www.alik.cz/v/kratke", Buffer.from(html))).toEqual([]);
  });

  it("retains non-breaking spaces and holds unfamiliar nested block layouts", () => {
    const page = "https://www.alik.cz/v/kratke";
    const card = (body: string) => Buffer.from(`<div class="vtip" data-link="/v/8"><div class="vtip-text">${body}</div></div>`);
    expect(extractJokePage("alik", page, card("A&nbsp;B"))).toMatchObject([{ text: "A B" }]);
    expect(extractJokePage("alik", page, card("První<div>Druhý</div><div>Třetí</div>"))).toEqual([]);
  });

  it("holds ČSVD wrappers when text is outside the supported body or hidden", () => {
    const url = "https://csvd.cz/vtip/fixture/";
    for (const html of [
      '<div class="tts_content_wrapper_1"><div>První</div><p>Druhý!</p></div>',
      '<div class="tts_content_wrapper_1" hidden><p>A B.</p></div>',
      '<div hidden><div class="tts_content_wrapper_1"><p>A B.</p></div></div>',
    ]) expect(extractJokePage("csvd", url, Buffer.from(html))).toEqual([]);
  });

  it("holds layout or visibility controls inherited from a source ancestor", () => {
    const alik = '<div style="white-space:pre"><div class="vtip" data-link="/v/8"><div class="vtip-text">První\nDruhý</div></div></div>';
    expect(extractJokePage("alik", "https://www.alik.cz/v/kratke", Buffer.from(alik))).toEqual([]);
    const commented = alik.replace("white-space:pre", "color:black;/* layout */white-space:pre");
    expect(extractJokePage("alik", "https://www.alik.cz/v/kratke", Buffer.from(commented))).toEqual([]);
    const csvd = '<div style="opacity:0"><div class="tts_content_wrapper_1"><p>A B.</p></div></div>';
    expect(extractJokePage("csvd", "https://csvd.cz/vtip/fixture/", Buffer.from(csvd))).toEqual([]);
  });

  it("extracts the ČSVD body only, retaining paragraphs and explicit breaks", () => {
    const html = '<p>Outside</p><div class="tts_content_wrapper_1"><p>One<br/>Two</p><p class="wp-block-paragraph">Three</p></div><!--atlasvoice:end--><p>Outside</p>';
    const url = "https://csvd.cz/vtip/fixture/";
    expect(extractJokePage("csvd", url, Buffer.from(html))).toMatchObject([{ text: "One\nTwo\nThree", attributionUrl: url, externalId: url }]);
  });
});

describe("joke identity", () => {
  it("retains the exact UTF-8 identity alongside a separate comparison digest", () => {
    const text = "  Žlutý,   dům! ";
    expect(identifyJoke(text).digest).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
    expect(identifyJoke(text).canonicalDigest).toBe(identifyJoke("žlutý dům").canonicalDigest);
  });

  it("only merges strongly overlapping near variants of sufficient length", () => {
    const a = identifyJoke("Na konci dlouhé cesty stojí vysoký dům a pod ním čeká nový vlak spolu se dvěma prázdnými vozy");
    const b = identifyJoke("Na konci dlouhé cesty stojí vysoký dům a pod ním čeká starý vlak spolu se dvěma prázdnými vozy");
    expect(areNearJokes(a.signature, b.signature)).toBe(true);
    expect(areNearJokes(a.signature, identifyJoke("Na konci dlouhé cesty dnes přijel nový vlak").signature)).toBe(false);
  });
});

describe("compiled queue", () => {
  it.each([0, 1, 2, 3, 4, 5, 11])("matches the reference queue for %i members", size => {
    const ids = Array.from({ length: size }, (_, index) => String(index));
    const checkpoint = createChangedRotation({
      ids, revision: "2", seed: "fixture", activationBucket: 10,
      previousAppearances: { "0": 9, "2": 9 }, previousBucket: ["0", "2"],
    });
    const blocks = compileRotation(checkpoint);
    expect(blocks.slotsByBucket.length).toBeLessThanOrEqual(size + 3);
    for (let delta = 0; delta < 80; delta++) {
      expect(blocks.slotsByBucket[sequenceIndex(delta, blocks.prefixLength, blocks.cycleLength)])
        .toEqual(jokesForSlots(checkpoint, 10 + delta, [0, 1]));
    }
  });
});
