import { createHmac, timingSafeEqual } from "node:crypto";
import { DbError, verifyVisibility } from "../db/store";
import type { DbState } from "../db/types";
import { recentDisplayCount } from "../images/reuse";
import { featuredCardLimit } from "./release-clock";

export const cursorLifetimeMs = 30 * 60_000;
const maxCursorLength = 4_096;
const base64url = /^[A-Za-z0-9_-]+$/;
const categorySlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type FeedScope = { categoryId: string; categorySlug?: string };
export type CursorScope = FeedScope | { retiredCategorySlug: string };

export interface FeedCursor {
  v: 1;
  categoryId: string | null;
  categorySlug?: string;
  incarnation: string;
  visibilityEpoch: number;
  revision: number;
  head: number;
  before: number | null;
  featureHour: number;
  jokeBucket: number;
  jokeRevision: number | null;
  // A public release sequence resolves the article's immutable image ID and fingerprint.
  recent: number[];
  features: number[];
  storyCount: number;
  expiresAt: number;
}

const unsigned = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const validSeqs = (values: unknown, max: number, head: number) =>
  Array.isArray(values) && values.length <= max && values.every(value => unsigned(value) && value > 0 && value <= head) &&
  new Set(values).size === values.length;

function validPayload(value: unknown): value is FeedCursor {
  if (!value || typeof value !== "object") return false;
  const c = value as Partial<FeedCursor>;
  return c.v === 1 && (c.categoryId === null || (typeof c.categoryId === "string" && c.categoryId.length <= 256)) &&
    (c.categorySlug === undefined || (c.categoryId !== null && typeof c.categorySlug === "string" &&
      c.categorySlug.length <= 128 && categorySlug.test(c.categorySlug))) &&
    typeof c.incarnation === "string" && /^[a-f0-9]{32}$/.test(c.incarnation) &&
    unsigned(c.visibilityEpoch) && unsigned(c.revision) && unsigned(c.head) &&
    (c.before === null || (unsigned(c.before) && c.before > 0 && c.before <= c.head)) &&
    unsigned(c.featureHour) && unsigned(c.jokeBucket) && (c.jokeRevision === null || (unsigned(c.jokeRevision) && c.jokeRevision > 0)) &&
    validSeqs(c.recent, recentDisplayCount, c.head) && validSeqs(c.features, featuredCardLimit, c.head) &&
    unsigned(c.storyCount) && unsigned(c.expiresAt);
}

function signature(payload: string, key: Uint8Array) {
  return createHmac("sha256", key).update("dobrovinky-feed-cursor-v1\n").update(payload).digest();
}

export function encodeFeedCursor(cursor: FeedCursor, key: Uint8Array): string {
  const payload = Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
  const token = payload + "." + signature(payload, key).toString("base64url");
  if (token.length > maxCursorLength) throw new Error("Feed cursor exceeds transport bound");
  return token;
}

/** Validate against a freshly read primary state before looking up a cached page. */
export function validateFeedCursor(token: string, key: Uint8Array, scope: CursorScope | undefined, now: number, state: DbState): FeedCursor {
  const bad = () => new DbError("Invalid feed cursor.", 400);
  if (typeof token !== "string" || token.length > maxCursorLength) throw bad();
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined || !base64url.test(body) || !base64url.test(mac) || mac.length !== 43) throw bad();
  const received = Buffer.from(mac, "base64url");
  if (received.toString("base64url") !== mac || !timingSafeEqual(received, signature(body, key))) throw bad();
  const bytes = Buffer.from(body, "base64url");
  if (bytes.toString("base64url") !== body) throw bad();
  let cursor: unknown;
  try { cursor = JSON.parse(bytes.toString("utf8")); } catch { throw bad(); }
  if (!validPayload(cursor)) throw bad();
  if (scope && "retiredCategorySlug" in scope) {
    if (cursor.categorySlug !== scope.retiredCategorySlug) throw bad();
    throw new DbError("Feed category is no longer available. Restart from the first page.", 409);
  }
  const expectedId = scope?.categoryId ?? null;
  // A signed slug still identifies the same URL if a restored primary changed its category ID.
  if (cursor.categorySlug === undefined ? cursor.categoryId !== expectedId : cursor.categorySlug !== scope?.categorySlug) throw bad();
  verifyVisibility(state, cursor);
  if (cursor.categoryId !== expectedId) throw bad();
  if (now >= cursor.expiresAt || cursor.head > state.lastReleaseSeq || cursor.revision > state.revision) {
    throw new DbError("Feed cursor has expired. Restart from the first page.", 409);
  }
  return cursor;
}
