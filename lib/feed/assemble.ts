import { DbError, integer, nonempty } from "../db/store";
import type { DbState, PublicCard, PublicJoke } from "../db/types";
import { recentDisplayCount, sameImage } from "../images/reuse";
import { cursorLifetimeMs, encodeFeedCursor, validateFeedCursor } from "./cursor";
import type { FeedCursor, FeedScope } from "./cursor";
import { featureHourMs, featuredCardLimit } from "./release-clock";

const jokeSlots = [4, 14];
const jokeBucketMs = 600_000;
const scanLimit = 500;
const batchSize = 50;

export interface FeedInput {
  scope?: FeedScope;
  cursor?: string;
  limit?: number;
}

export interface FeedPage {
  state: DbState;
  snapshotRevision: number;
  storiesBefore: number;
  head: number;
  featureHour: number;
  jokeBucket: number;
  jokeRevision: number | null;
  featured: PublicCard[];
  timeline: PublicCard[];
  jokes: Array<{ afterStory: number; joke: PublicJoke }>;
  nextCursor: string | null;
}

interface FeedSnapshot {
  state: DbState;
  latestFeatureHour(nominalHour: number): Promise<number | null>;
  features(hour: number, categoryId?: string): Promise<PublicCard[]>;
  recent(seqs: number[]): Promise<Map<number, PublicCard["image"]>>;
  scan(input: { head: number; before: number | null; limit: number; categoryId?: string }): Promise<PublicCard[]>;
  jokes(bucket: number, revision: number | null | undefined, slots: readonly number[]):
    Promise<{ revision: number | null; jokes: Array<PublicJoke | null> }>;
}

export function feedClock(now: number) {
  integer(now, "feed clock", 0, Number.MAX_SAFE_INTEGER - cursorLifetimeMs);
  return { featureHour: Math.floor(now / featureHourMs) * featureHourMs, jokeBucket: Math.floor(now / jokeBucketMs) };
}

export async function assembleFeed(input: FeedInput, db: FeedSnapshot, now: number, key?: Uint8Array): Promise<FeedPage> {
  const limit = integer(input.limit ?? 25, "feed limit", 1, 100);
  const categoryId = input.scope && nonempty(input.scope.categoryId, "feed category");
  if (!key || key.byteLength < 32) throw new Error("Feed reads require a dedicated cursor signing key of at least 32 bytes");
  const { state } = db;
  const cursor = input.cursor === undefined ? undefined : validateFeedCursor(input.cursor, key, input.scope, now, state);
  const times = cursor ?? feedClock(now);
  const featureHour = cursor ? cursor.featureHour : await db.latestFeatureHour(times.featureHour) ?? times.featureHour;
  const head = cursor?.head ?? state.lastReleaseSeq;
  const snapshotRevision = cursor?.revision ?? state.revision;
  const previousCount = cursor?.storyCount ?? 0;
  const recentSeqs = cursor ? [...cursor.recent] : [];
  const recent = recentSeqs.length ? await db.recent(recentSeqs) : new Map<number, PublicCard["image"]>();
  if (recent.size !== recentSeqs.length) throw new DbError("Feed images changed. Restart from the first page.");
  function repeatsImage(card: PublicCard) {
    return recentSeqs.some(seq => sameImage(card.image, recent.get(seq)!));
  }
  function remember(card: PublicCard) {
    recent.set(card.releaseSeq, card.image);
    recentSeqs.push(card.releaseSeq);
    if (recentSeqs.length > recentDisplayCount) recent.delete(recentSeqs.shift()!);
  }

  const featured: PublicCard[] = [];
  if (!cursor) {
    for (const card of await db.features(featureHour, categoryId)) {
      if (featured.length === Math.min(featuredCardLimit, limit)) break;
      if (card.releaseSeq > head || repeatsImage(card)) continue;
      featured.push(card);
      remember(card);
    }
  }
  const excluded = cursor?.features ?? featured.map(card => card.releaseSeq);
  const timeline: PublicCard[] = [];
  let before = cursor?.before ?? null;
  let scanned = 0;
  let hasMore = head > 0 && (before === null || before > 1);
  while (hasMore && scanned < scanLimit) {
    const batchLimit = Math.min(batchSize, scanLimit - scanned);
    const batch = await db.scan({ head, before, categoryId, limit: batchLimit });
    let used = 0;
    for (const card of batch) {
      const show = !excluded.includes(card.releaseSeq) && !repeatsImage(card);
      if (show && featured.length + timeline.length === limit) break;
      before = card.releaseSeq;
      used++;
      if (!show) continue;
      timeline.push(card);
      remember(card);
    }
    scanned += used;
    hasMore = before !== 1 && (used < batch.length || batch.length === batchLimit);
    if (featured.length + timeline.length === limit) break;
  }

  const storyCount = previousCount + featured.length + timeline.length;
  const slots = categoryId === undefined
    ? jokeSlots.flatMap((at, slot) => at > previousCount && at <= storyCount ? [slot] : [])
    : [];
  const rotation = categoryId === undefined
    ? await db.jokes(times.jokeBucket, cursor?.jokeRevision, slots)
    : { revision: null, jokes: [] };
  const jokes = slots.flatMap((slot, index) => {
    const joke = rotation.jokes[index];
    return joke ? [{ afterStory: jokeSlots[slot], joke }] : [];
  });
  const next: FeedCursor = {
    v: 1, categoryId: categoryId ?? null, categorySlug: input.scope?.categorySlug, incarnation: state.incarnation, visibilityEpoch: state.visibilityEpoch,
    revision: snapshotRevision, head, before, featureHour, jokeBucket: times.jokeBucket,
    jokeRevision: rotation.revision, recent: recentSeqs, features: excluded, storyCount,
    expiresAt: cursor?.expiresAt ?? now + cursorLifetimeMs,
  };
  return {
    state, snapshotRevision, storiesBefore: previousCount, head, featureHour, jokeBucket: times.jokeBucket, jokeRevision: rotation.revision,
    featured, timeline, jokes, nextCursor: hasMore ? encodeFeedCursor(next, key) : null,
  };
}
