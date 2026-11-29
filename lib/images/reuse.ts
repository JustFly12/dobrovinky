import { httpsUrl } from "../ingestion/network-policy";

export interface ImageIdentity {
  digest: string;
  dHash: string;
  normalizedUrl: string;
}

export const recentDisplayCount = 39;
export const stockCooldownMs = 30 * 86_400_000;

export function normalizeImageUrl(input: string): string {
  const url = httpsUrl(input);
  // Preserve sizing, signature and other representation parameters, and their order.
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_[a-z_]+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

export function hammingDistance(a: string, b: string): number {
  if (!/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b)) throw new TypeError("Expected lowercase 64-bit hex hashes");
  let bits = BigInt("0x" + a) ^ BigInt("0x" + b);
  let count = 0;
  while (bits) {
    count++;
    bits &= bits - 1n;
  }
  return count;
}

export function sameImage(a: ImageIdentity, b: ImageIdentity): boolean {
  return a.digest === b.digest || a.normalizedUrl === b.normalizedUrl || hammingDistance(a.dHash, b.dHash) <= 8;
}

export function checkReuse(candidate: ImageIdentity, options: {
  now: number;
  pool: boolean;
  displayed: readonly ImageIdentity[];
  uses: readonly (ImageIdentity & { usedAt: number })[];
}): "usable" | "display-window" | "pool-cooldown" {
  if (options.displayed.slice(-recentDisplayCount).some(image => sameImage(candidate, image))) return "display-window";
  if (options.pool && options.uses.some(image => image.usedAt > options.now - stockCooldownMs && sameImage(candidate, image))) {
    return "pool-cooldown";
  }
  return "usable";
}

/** Feed assembly supplies visible cards in display order and a resolved window from its validated cursor. */
export function selectDisplayedCards<T extends { id: string; image: ImageIdentity }>(
  ordered: readonly T[],
  options: {
    limit: number;
    recent?: readonly T["image"][];
    excludeIds?: readonly string[];
  },
): { cards: T[]; recent: T["image"][]; scanned: number } {
  if (!Number.isSafeInteger(options.limit) || options.limit < 0) throw new RangeError("Invalid card limit");
  const cards: T[] = [];
  const recent = (options.recent ?? []).slice(-recentDisplayCount);
  const excluded = new Set(options.excludeIds);
  let scanned = 0;
  for (const card of ordered) {
    if (cards.length === options.limit) break;
    scanned++;
    if (excluded.has(card.id) || recent.some(image => sameImage(image, card.image))) continue;
    excluded.add(card.id);
    cards.push(card);
    recent.push(card.image);
    if (recent.length > recentDisplayCount) recent.shift();
  }
  return { cards, recent, scanned };
}
