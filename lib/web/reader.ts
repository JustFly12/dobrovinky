import 'server-only';
import { createHash } from 'node:crypto';
import { openWebReader } from '../db/web-reader';
import { DbError } from '../db/store';
import type { DbState, PublicArticle, PublicCategory } from '../db/types';
import { feedClock, type FeedPage } from '../feed/assemble';
import { webClock } from './config';
import { ReaderHttpError } from './http';

export const mobilePageSize = 43;
export type TextRequest = { kind: 'home'; cursor?: string } |
  { kind: 'category'; slug: string; cursor?: string } | { kind: 'article'; slug: string };

type Catalog = PublicCategory[];
type Payload = { kind: 'home'; catalog: Catalog; feed: FeedPage } |
  { kind: 'category'; catalog: Catalog; category: PublicCategory; feed: FeedPage } |
  { kind: 'article'; catalog: Catalog; article: PublicArticle } | null;
type Entry = { state: DbState; expires: number; value: Payload };
const ttl = 300_000;
const maxEntries = 128;
const maxBytes = 32 * 1024 * 1024;
const processCache = globalThis as typeof globalThis & { dobrovinkyText?: Map<string, Entry & { bytes: number }> };
const entries = processCache.dobrovinkyText ??= new Map();

export function expireTextCache() { entries.clear(); }

function sameState(a: DbState, b: DbState) {
  return a.incarnation === b.incarnation && a.visibilityEpoch === b.visibilityEpoch &&
    a.revision === b.revision && a.lastReleaseSeq === b.lastReleaseSeq;
}

function remember(key: string, entry: Entry) {
  const bytes = Buffer.byteLength(JSON.stringify(entry.value));
  if (bytes > maxBytes) return;
  const now = performance.now();
  let total = bytes;
  for (const [id, current] of entries) {
    if (current.expires <= now || id === key) entries.delete(id);
    else total += current.bytes;
  }
  while (entries.size >= maxEntries || total > maxBytes) {
    const oldest = entries.keys().next().value!;
    total -= entries.get(oldest)!.bytes;
    entries.delete(oldest);
  }
  entries.set(key, { ...entry, bytes });
}

function cursorError(error: unknown, categoryMissing = false) {
  if (error instanceof DbError && (error.status === 400 || error.status === 409)) return new ReaderHttpError(error.status, categoryMissing);
  return new ReaderHttpError(503);
}

function feedScope(category: PublicCategory | null) {
  return category ? { categoryId: category.id, categorySlug: category.slug } : undefined;
}

function cursorScope(request: TextRequest, category: PublicCategory | null) {
  if (request.kind === 'category' && !category) return { retiredCategorySlug: request.slug };
  return feedScope(category);
}

// Next pages cannot set arbitrary HTTP statuses. The Node proxy checks expected
// failures, and the dynamic page still independently checks the primary for its payload.
export async function preflightText(request: TextRequest) {
  let reader: ReturnType<typeof openWebReader> | undefined;
  try {
    reader = openWebReader();
    const state = await reader.getState();
    if (request.kind === 'article' || request.cursor === undefined) return;
    const category = request.kind === 'category' ? await reader.getCategory(request.slug) : null;
    try {
      reader.validateFeedCursor(request.cursor, cursorScope(request, category), webClock(), state);
    } catch (error) { throw cursorError(error, request.kind === 'category' && !category); }
  } catch (error) {
    if (error instanceof ReaderHttpError) throw error;
    throw new ReaderHttpError(503);
  } finally { reader?.close(); }
}

export async function readMobileText(request: TextRequest): Promise<Payload> {
  let reader: ReturnType<typeof openWebReader> | undefined;
  try {
    reader = openWebReader();
    for (let attempt = 0; attempt < 3; attempt++) {
      const state = await reader.getState();
      const now = webClock();
      const category = request.kind === 'category' ? await reader.getCategory(request.slug) : null;
      const categoryMissing = request.kind === 'category' && !category;
      const scope = feedScope(category);
      const token = request.kind === 'article' ? undefined : request.cursor;
      let cursor;
      if (token !== undefined) {
        try { cursor = reader.validateFeedCursor(token, cursorScope(request, category), now, state); }
        catch (error) {
          if (!sameState(state, await reader.getState())) continue;
          throw cursorError(error, categoryMissing);
        }
      }
      if (categoryMissing) {
        if (sameState(state, await reader.getState())) return null;
        continue;
      }
      const clock = cursor ?? feedClock(now);
      const key = JSON.stringify([state.incarnation, state.visibilityEpoch, state.revision, state.lastReleaseSeq,
        request.kind, request.kind === 'home' ? null : request.slug, scope?.categoryId,
        request.kind === 'article' ? null : [cursor?.revision ?? state.revision, cursor?.head ?? state.lastReleaseSeq,
          clock.featureHour, clock.jokeBucket, cursor?.jokeRevision, token && createHash('sha256').update(token).digest('hex')]]);
      const hit = entries.get(key);
      if (hit && hit.expires > performance.now() && sameState(hit.state, state)) {
        if (!sameState(state, await reader.getState())) continue;
        entries.delete(key);
        entries.set(key, hit);
        return hit.value;
      }

      let value: Payload;
      try {
        const catalog = await reader.listCategories();
        if (request.kind === 'article') {
          const article = await reader.getArticle(request.slug, state);
          value = article ? { kind: 'article', article, catalog } : null;
        } else {
          const feed = await reader.readFeed({ scope, cursor: token, limit: mobilePageSize }, now);
          if (!sameState(state, feed.state)) continue;
          value = category ? { kind: 'category', category, feed, catalog } : { kind: 'home', feed, catalog };
        }
      } catch (error) {
        if (!sameState(state, await reader.getState())) continue;
        throw token === undefined ? new ReaderHttpError(503) : cursorError(error);
      }
      if (!sameState(state, await reader.getState())) continue;
      remember(key, { state, expires: performance.now() + ttl, value });
      return value;
    }
    throw new ReaderHttpError(503);
  } catch (error) {
    if (error instanceof ReaderHttpError) throw error;
    throw new ReaderHttpError(503);
  } finally { reader?.close(); }
}
