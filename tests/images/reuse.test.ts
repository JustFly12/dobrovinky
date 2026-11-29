import { expect, test } from "vitest";
import { checkReuse, normalizeImageUrl, sameImage, selectDisplayedCards, stockCooldownMs } from "../../lib/images/reuse";

const image = (id: number, dHash: string) => ({
  digest: id.toString(16).padStart(64, "0"), dHash, normalizedUrl: "https://photos.example/" + id,
});
const base = image(1, "0000000000000000");
const close = image(2, "00000000000000ff");

test("identifies each duplicate signal independently and honors the inclusive distance boundary", () => {
  expect(normalizeImageUrl("https://Photos.example/a?fit=cover&utm_source=feed&w=300#tag"))
    .toBe("https://photos.example/a?fit=cover&w=300");
  expect(sameImage(base, { ...image(3, "ffffffffffffffff"), digest: base.digest })).toBe(true);
  expect(sameImage(base, { ...image(3, "ffffffffffffffff"), normalizedUrl: base.normalizedUrl })).toBe(true);
  expect(sameImage(base, close)).toBe(true);
  expect(sameImage(base, image(3, "00000000000001ff"))).toBe(false);
});

test("simulates 31 days with withdrawn pool use and the 40-card display window", () => {
  const usedAt = Date.UTC(2026, 10, 1);
  for (let day = 0; day <= 31; day++) {
    const now = usedAt + day * 86_400_000;
    expect(checkReuse(close, { now, pool: true, displayed: [], uses: [{ ...base, usedAt }] }))
      .toBe(day < 30 ? "pool-cooldown" : "usable");
  }
  expect(stockCooldownMs).toBe(30 * 86_400_000);

  const featured = { id: "feature", image: base };
  const duplicate = { id: "different-story", image: close };
  // Derive 39 spaced signatures from affine functions on six input bits.
  const separate = Array.from({ length: 39 }, (_, i) => {
    const n = i + 2;
    let hash = 0n;
    for (let bit = 0; bit < 64; bit++) {
      const parity = (bit & n).toString(2).replaceAll("0", "").length % 2;
      hash = (hash << 1n) | BigInt(parity);
    }
    return { id: "story-" + i, image: image(i + 3, hash.toString(16).padStart(16, "0")) };
  });
  const first = selectDisplayedCards([featured, ...separate.slice(0, 21)], { limit: 30 });
  // Scoped pagination inputs have already omitted rows outside the category.
  const second = selectDisplayedCards([featured, duplicate, ...separate.slice(21), duplicate], {
    limit: 30, recent: first.recent, excludeIds: [featured.id],
  });
  expect(second.scanned).toBe(21);
  expect(second.cards.map(card => card.id)).toEqual([...separate.slice(21).map(card => card.id), duplicate.id]);
  expect(second.recent).toHaveLength(39);
});
