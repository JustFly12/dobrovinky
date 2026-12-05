import { assembleFeed } from "../feed/assemble";
import type { FeedInput } from "../feed/assemble";
import { validateFeedCursor } from "../feed/cursor";
import type { CursorScope } from "../feed/cursor";
import { assertSlots, sequenceIndex } from "../jokes/rotation";
import { connect } from "./connection";
import type { Row, Session } from "./connection";
import { lookupPublishedMediaGrant } from "./published-media";
import { DbError, first, integer, mapState, nonempty, num, optionalStr, parse, placeholders, required, str, verifyVisibility } from "./store";
import type {
  DatabaseTarget, DbState, PublicArticle, PublicCard, PublicCategory, PublicChange, PublicImage, PublicJoke, PublicJokePool, ScanInput,
} from "./types";

const cardFields = "a.id,a.slug,a.category_id,a.release_seq,a.released_at,a.headline,a.perex,a.image";

function card(row: Row): PublicCard {
  return {
    id: str(row, "id"), slug: str(row, "slug"), categoryId: str(row, "category_id"),
    releaseSeq: num(row, "release_seq"), releasedAt: num(row, "released_at"), headline: str(row, "headline"),
    perex: str(row, "perex"), image: parse(row, "image"),
  };
}

function category(row: Row): PublicCategory {
  return { id: str(row, "id"), slug: str(row, "slug"), label: str(row, "label"), parentId: optionalStr(row, "parent_id") };
}

async function publicState(tx: Session) {
  return mapState(required(await first(tx, `SELECT incarnation,revision,visibility_epoch,last_release_seq,last_release_at
    FROM public_state WHERE singleton=1`), "Database needs migration"));
}

async function scanCards(tx: Session, head: number, before: number | null, limit: number, categoryId?: string) {
  const upper = before === null ? head : Math.min(head, before - 1);
  const rows = categoryId === undefined
    ? await tx.query(`SELECT ${cardFields} FROM public_article a
      WHERE a.delivery_verified=1 AND a.release_seq<=? ORDER BY a.release_seq DESC LIMIT ?`, [upper, limit])
    : await tx.query(`SELECT ${cardFields} FROM public_category_member m JOIN public_article a ON a.id=m.article_id
      WHERE a.delivery_verified=1 AND m.category_id=? AND m.release_seq<=? ORDER BY m.release_seq DESC LIMIT ?`,
      [nonempty(categoryId, "category"), upper, limit]);
  return rows.map(card);
}

async function getFeatures(tx: Session, hour: number, categoryId?: string) {
  const rows = categoryId === undefined
    ? await tx.query(`SELECT ${cardFields} FROM public_feature f JOIN public_article a ON f.article_id=a.id
      WHERE a.delivery_verified=1 AND f.hour=? ORDER BY f.rank LIMIT 100`, [hour])
    : await tx.query(`SELECT ${cardFields} FROM public_feature f JOIN public_article a ON f.article_id=a.id
      JOIN public_category_member m ON m.article_id=a.id WHERE a.delivery_verified=1
      AND f.hour=? AND m.category_id=? ORDER BY f.rank LIMIT 100`, [hour, nonempty(categoryId, "category")]);
  return rows.map(card);
}

async function selectJokes(tx: Session, bucket: number, revision: number | null | undefined,
  absoluteSlots: readonly number[]) {
  integer(bucket, "joke bucket");
  assertSlots(absoluteSlots);
  const empty = () => ({ revision: null, jokes: absoluteSlots.map(() => null) });
  if (revision === null) return empty();
  const pool = revision === undefined
    ? await first(tx, `SELECT p.revision,p.activation_bucket,s.prefix_length,s.cycle_length
      FROM public_joke_pool_state p JOIN public_joke_sequence s USING(revision)
      WHERE p.activation_bucket<=? ORDER BY p.activation_bucket DESC LIMIT 1`, [bucket])
    : await first(tx, `SELECT p.revision,p.activation_bucket,s.prefix_length,s.cycle_length
      FROM public_joke_pool_state p JOIN public_joke_sequence s USING(revision)
      WHERE p.revision=? AND p.activation_bucket<=?
      AND p.activation_bucket=(SELECT MAX(activation_bucket) FROM public_joke_pool_state WHERE activation_bucket<=?)`,
      [integer(revision, "joke pool revision", 1), bucket, bucket]);
  if (!pool) {
    if (revision !== undefined) throw new DbError("Pinned joke revision is unavailable", 409);
    return empty();
  }
  const activeRevision = num(pool, "revision");
  const index = sequenceIndex(bucket - num(pool, "activation_bucket"), num(pool, "prefix_length"), num(pool, "cycle_length"));
  const block = absoluteSlots.length ? await first(tx, `SELECT
    a.joke_id AS id0,a.text AS text0,a.label AS label0,a.attribution_url AS url0,
    z.joke_id AS id1,z.text AS text1,z.label AS label1,z.attribution_url AS url1
    FROM public_joke_bucket b
    LEFT JOIN public_joke_pool a ON a.revision=b.revision AND a.ordinal=b.first_ordinal
    LEFT JOIN public_joke_pool z ON z.revision=b.revision AND z.ordinal=b.second_ordinal
    WHERE b.revision=? AND b.block_index=?`, [activeRevision, index]) : undefined;
  const jokes = absoluteSlots.map((slot): PublicJoke | null => {
    if (!block || block[`id${slot}`] === null) return null;
    return { id: str(block, `id${slot}`), text: str(block, `text${slot}`), label: str(block, `label${slot}`),
      attributionUrl: str(block, `url${slot}`) };
  });
  return { revision: activeRevision, jokes };
}

export function createReader(target: DatabaseTarget, options: {
  clock?: () => number; cursorKey?: Uint8Array; brokerDeadline?: number;
} = {}) {
  const cursorKey = options.cursorKey && Buffer.from(options.cursorKey);
  const clock = options.clock ?? Date.now;
  const db = connect(target, "reader", options.brokerDeadline);
  return {
    getState: () => db.read(publicState),
    getPublishedMediaGrant: (key: Parameters<typeof lookupPublishedMediaGrant>[1]) =>
      db.read(tx => lookupPublishedMediaGrant(tx, key)),
    validateFeedCursor: (cursor: string, scope: CursorScope | undefined, now: number, state: DbState) => {
      if (!cursorKey || cursorKey.byteLength < 32) throw new Error("A dedicated cursor signing key is required");
      return validateFeedCursor(cursor, cursorKey, scope, now, state);
    },
    readFeed: (input: FeedInput = {}, now = clock()) => db.read(async tx => assembleFeed(input, {
      state: await publicState(tx),
      latestFeatureHour: async nominalHour => {
        const row = await first(tx, "SELECT hour FROM public_feature_snapshot WHERE hour<=? ORDER BY hour DESC LIMIT 1", [nominalHour]);
        return row ? num(row, "hour") : null;
      },
      features: (hour, categoryId) => getFeatures(tx, hour, categoryId),
      recent: async seqs => {
        const rows = await tx.query(`SELECT release_seq,image FROM public_article
          WHERE delivery_verified=1 AND release_seq IN (${placeholders(seqs.length)})`, seqs);
        return new Map(rows.map(row => [num(row, "release_seq"), parse<PublicImage>(row, "image")]));
      },
      scan: ({ head, before, limit, categoryId }) => scanCards(tx, head, before, limit, categoryId),
      jokes: (bucket, revision, slots) => selectJokes(tx, bucket, revision, slots),
    }, now, cursorKey)),
    getCategory: (slug: string) => db.read(async tx => {
      const row = await first(tx, "SELECT id,slug,label,parent_id FROM public_category WHERE slug=?", [nonempty(slug, "slug")]);
      return row ? category(row) : null;
    }),
    listCategories: () => db.read(async tx =>
      (await tx.query("SELECT id,slug,label,parent_id FROM public_category ORDER BY slug LIMIT 500")).map(category)),
    getArticle: (slug: string, expectedVisibility?: Pick<DbState, "incarnation" | "visibilityEpoch">) =>
      db.read(async tx => {
        verifyVisibility(await publicState(tx), expectedVisibility);
        const row = await first(tx, `SELECT a.*,
          c.slug AS category_slug,c.label,c.parent_id FROM public_article a
          JOIN public_category c ON c.id=a.category_id WHERE a.delivery_verified=1 AND a.slug=?`, [nonempty(slug, "slug")]);
        if (!row) return null;
        const article: PublicArticle = {
          ...card(row), category: { id: str(row, "category_id"), slug: str(row, "category_slug"),
            label: str(row, "label"), parentId: optionalStr(row, "parent_id") },
          publisher: parse(row, "publisher"), czech: parse(row, "czech"),
          original: row.original === null ? null : parse(row, "original"),
          translationNotice: optionalStr(row, "translation_notice"),
          ...(row.edition_scope === "full" || row.edition_scope === "shortened" ? { editionScope: row.edition_scope } : {}),
        };
        return article;
      }),
    scanCards: (input: ScanInput) => db.read(async tx => {
      const limit = integer(input.limit, "scan limit", 1, 500);
      const state = await publicState(tx);
      verifyVisibility(state, input.expectedVisibility);
      const head = Math.min(input.head === undefined ? state.lastReleaseSeq : integer(input.head, "head"), state.lastReleaseSeq);
      const before = input.before === undefined ? null : integer(input.before, "before");
      return { state, head, cards: await scanCards(tx, head, before, limit, input.categoryId) };
    }),
    getFeatures: (hour: number, scope?: Pick<DbState, "incarnation" | "visibilityEpoch">, categoryId?: string) => db.read(async tx => {
      verifyVisibility(await publicState(tx), scope);
      const at = integer(hour, "feature hour");
      return getFeatures(tx, at, categoryId);
    }),
    getJokePool: (bucket: number, revision?: number, scope?: Pick<DbState, "incarnation" | "visibilityEpoch">) =>
      db.read(async tx => {
        verifyVisibility(await publicState(tx), scope);
        integer(bucket, "bucket");
        const row = revision === undefined
          ? await first(tx, "SELECT * FROM public_joke_pool_state WHERE activation_bucket<=? ORDER BY activation_bucket DESC LIMIT 1", [bucket])
          : await first(tx, `SELECT * FROM public_joke_pool_state WHERE activation_bucket<=? AND revision=?
            AND activation_bucket=(SELECT MAX(activation_bucket) FROM public_joke_pool_state WHERE activation_bucket<=?)`,
          [bucket, integer(revision, "pool revision", 1), bucket]);
        if (!row) return null;
        const activeRevision = num(row, "revision");
        const members = await tx.query(`SELECT joke_id,text,label,attribution_url FROM public_joke_pool
          WHERE revision=? ORDER BY ordinal LIMIT 500`, [activeRevision]);
        const pool: PublicJokePool = { revision: activeRevision, activationBucket: num(row, "activation_bucket"),
          algorithmVersion: str(row, "algorithm_version"), checkpoint: parse(row, "checkpoint"),
          members: members.map(joke => ({ id: str(joke, "joke_id"), text: str(joke, "text"),
            label: str(joke, "label"), attributionUrl: str(joke, "attribution_url") })) };
        return pool;
      }),
    jokesForPage: (bucket: number, revision: number | null | undefined, absoluteSlots: readonly number[],
      scope?: Pick<DbState, "incarnation" | "visibilityEpoch">) => db.read(async tx => {
      const state = await publicState(tx);
      verifyVisibility(state, scope);
      return { state, ...await selectJokes(tx, bucket, revision, absoluteSlots) };
    }),
    getChange: (eventId: string) => db.read(async tx => {
      const state = await publicState(tx);
      const row = await first(tx, "SELECT * FROM public_change WHERE id=? AND incarnation=?",
        [nonempty(eventId, "event ID"), state.incarnation]);
      if (!row) return null;
      const change: PublicChange = { id: str(row, "id"), incarnation: state.incarnation, revision: num(row, "revision"),
        kind: str(row, "kind") as PublicChange["kind"], slugs: parse(row, "slugs"), categoryIds: parse(row, "categories") };
      return change;
    }),
    close: () => db.close(),
  };
}

export type PublicationReader = ReturnType<typeof createReader>;
