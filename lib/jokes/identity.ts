import { createHash } from "node:crypto";
import fitRules from "../joke-fit-rules.json";
import { validateJokeFit } from "../joke-fit";

export const FIT_RULES_VERSION = String(fitRules.version);
export const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

export function identifyJoke(text: string) {
  const canonical = text.normalize("NFC").toLocaleLowerCase("cs")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return {
    digest: sha256(text),
    canonicalDigest: sha256(canonical),
    signature: canonical.split(" ").filter(Boolean),
    fit: validateJokeFit(text),
  };
}

/** One token edit and at least 3/4 distinct adjacent token pairs in common.
 * Comparison only, limited to fairly long texts to avoid merging short common phrases.
 */
export function areNearJokes(a: readonly string[], b: readonly string[]): boolean {
  if (Math.min(a.length, b.length) < 10 || Math.abs(a.length - b.length) > 1) return false;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  let different = false;
  for (let index = 0, other = 0; index < shorter.length; index++, other++) {
    if (shorter[index] === longer[other]) continue;
    if (different) return false;
    different = true;
    if (shorter.length !== longer.length && shorter[index] !== longer[++other]) return false;
  }
  const shingles = (tokens: readonly string[]) => new Set(tokens.slice(1).map((word, i) => tokens[i] + " " + word));
  const left = shingles(a);
  const right = shingles(b);
  const intersection = [...left].filter(pair => right.has(pair)).length;
  return intersection * 4 >= (left.size + right.size - intersection) * 3;
}
