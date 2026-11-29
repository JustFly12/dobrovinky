import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";

const hour = Date.UTC(2026, 10, 29, 12);
const bucket = hour / 600_000;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close();
});

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-feed-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const target = { kind: "local" as const, filename: join(dir, "feed.sqlite") };
  let now = hour;
  const clock = () => now;
  const migrator = createMigrator(target, clock);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const db = new DatabaseSync(target.filename);
  cleanup.push(() => db.close());
  db.exec(`INSERT INTO public_category VALUES ('parent','parent','Parent',NULL),
    ('child','child','Child','parent'),('other','other','Other',NULL)`);
  const reader = createReader(target, { clock, cursorKey: Buffer.alloc(32, 41) });
  cleanup.push(() => reader.close());
  const add = (seq: number, category = "child", photo = String(seq), dHash = digest(photo).slice(0, 16)) => {
    const image = { id: `image-${photo}`, dHash, digest: digest(photo),
      normalizedUrl: `https://images.example.org/${photo}` };
    const id = `article-${seq}`;
    db.prepare(`INSERT INTO public_article (id,slug,category_id,release_seq,released_at,headline,perex,image,publisher,czech,delivery_verified)
      VALUES (?,?,?,?,?,?,'Perex',?,'{}','{}',1)`).run(id, id, category, seq, clock(), id, JSON.stringify(image));
    for (const scope of category === "child" ? ["parent", "child"] : [category]) {
      db.prepare("INSERT INTO public_category_member VALUES (?,?,?)").run(scope, id, seq);
    }
    db.prepare(`UPDATE public_state SET revision=revision+1,
      last_release_seq=MAX(last_release_seq,?),last_release_at=?`).run(seq, clock());
  };
  const features = (...seqs: number[]) => {
    db.prepare("INSERT INTO public_feature_snapshot VALUES (?)").run(hour);
    for (const [rank, seq] of seqs.entries()) {
      db.prepare("INSERT INTO public_feature VALUES (?,?,?)").run(hour, rank, `article-${seq}`);
    }
  };
  const jokes = (revision: number, startBucket: number) => {
    db.prepare("INSERT INTO public_joke_pool_state VALUES (?,?,'[]','fixture')").run(revision, startBucket);
    db.prepare("INSERT INTO public_joke_sequence VALUES (?,0,1)").run(revision);
    for (const ordinal of [0, 1]) {
      db.prepare("INSERT INTO public_joke_pool VALUES (?,?,?,'Text','Source','https://jokes.example.org')")
        .run(revision, ordinal, `joke-${revision}-${ordinal}`);
    }
    db.prepare("INSERT INTO public_joke_bucket VALUES (?,0,0,1)").run(revision);
  };
  return { reader, db, add, features, jokes, setClock: (value: number) => { now = value; } };
}

it("freezes features, joke bucket and sequence head when publication advances between pages", async () => {
  const f = await fixture();
  for (let seq = 1; seq <= 20; seq++) f.add(seq);
  f.features(15, 12);
  f.jokes(1, bucket);
  const first = await f.reader.readFeed({ limit: 5 });
  expect(first.featured.map(card => card.releaseSeq)).toEqual([15, 12]);
  expect(first.timeline.map(card => card.releaseSeq)).toEqual([20, 19, 18]);
  expect(first.jokes.map(({ afterStory, joke }) => [afterStory, joke.id])).toEqual([[4, "joke-1-0"]]);
  expect(await f.reader.readFeed({ limit: 5 })).toEqual(first);
  f.setClock(hour + 600_000);
  f.add(21);
  f.jokes(2, bucket + 1);
  const next = await f.reader.readFeed({ cursor: first.nextCursor!, limit: 10 });
  expect(next.featured).toEqual([]);
  expect(next.storiesBefore).toBe(5);
  expect(next.timeline.map(card => card.releaseSeq)).toEqual([17, 16, 14, 13, 11, 10, 9, 8, 7, 6]);
  expect(next.jokes.map(({ afterStory, joke }) => [afterStory, joke.id])).toEqual([[14, "joke-1-1"]]);
  expect(await f.reader.readFeed({ limit: 5 })).toMatchObject({
    jokeRevision: 2, timeline: [{ releaseSeq: 21 }, { releaseSeq: 20 }, { releaseSeq: 19 }],
  });
});

it("carries the displayed-image window across scoped pages and rejects tampering and cutovers", async () => {
  const f = await fixture();
  f.add(1);
  const near = (BigInt("0x" + digest("repeat").slice(0, 16)) ^ 1n).toString(16).padStart(16, "0");
  f.add(2, "child", "near-repeat", near);
  f.add(3, "other");
  f.add(4, "child", "repeat");
  f.add(5);
  f.features(4);
  const scope = { categoryId: "parent" };
  const first = await f.reader.readFeed({ scope, limit: 2 });
  expect(first.featured.map(card => card.releaseSeq)).toEqual([4]);
  expect(first.timeline.map(card => card.releaseSeq)).toEqual([5]);
  const cursor = first.nextCursor!;
  expect((await f.reader.readFeed({ scope, cursor, limit: 2 })).timeline.map(card => card.releaseSeq)).toEqual([1]);
  await expect(f.reader.readFeed({ cursor })).rejects.toMatchObject({ status: 400 });
  await expect(f.reader.readFeed({ scope, cursor: "x" + cursor.slice(1) })).rejects.toMatchObject({ status: 400 });
  f.setClock(hour + 1_800_000);
  await expect(f.reader.readFeed({ scope, cursor })).rejects.toMatchObject({ status: 409 });
  f.setClock(hour);
  const original = (await f.reader.getState()).incarnation;
  f.db.exec("UPDATE public_state SET visibility_epoch=visibility_epoch+1");
  await expect(f.reader.readFeed({ scope, cursor })).rejects.toMatchObject({ status: 409 });
  f.db.prepare("UPDATE public_state SET visibility_epoch=visibility_epoch-1,incarnation=?").run(
    original === "a".repeat(32) ? "b".repeat(32) : "a".repeat(32),
  );
  await expect(f.reader.readFeed({ scope, cursor })).rejects.toMatchObject({ status: 409 });
});

it("paginates beyond 500 rejected candidates using the last scanned key", async () => {
  const f = await fixture();
  f.add(1, "child", "distinct");
  f.db.exec("BEGIN");
  for (let seq = 2; seq <= 502; seq++) f.add(seq, "child", "repeat");
  f.db.exec("COMMIT");
  const first = await f.reader.readFeed({ limit: 2 });
  expect(first.timeline.map(card => card.releaseSeq)).toEqual([502]);
  const next = await f.reader.readFeed({ cursor: first.nextCursor!, limit: 2 });
  expect(next.timeline.map(card => card.releaseSeq)).toEqual([1]);
  expect(next.nextCursor).toBeNull();
});

it("returns empty or short content with no invented joke cards", async () => {
  const f = await fixture();
  expect(await f.reader.readFeed({})).toMatchObject({ featured: [], timeline: [], jokes: [], nextCursor: null });
  f.jokes(1, bucket);
  f.add(1);
  expect(await f.reader.readFeed({})).toMatchObject({ timeline: [{ releaseSeq: 1 }], jokes: [], nextCursor: null });
  f.features(1);
  expect(await f.reader.readFeed({ limit: 1 })).toMatchObject({
    featured: [{ releaseSeq: 1 }], timeline: [], jokes: [], nextCursor: null,
  });
});

it("traverses 500 visible stories exactly once in chronology across keyset pages", async () => {
  const f = await fixture();
  f.db.exec("BEGIN");
  for (let seq = 1; seq <= 500; seq++) f.add(seq);
  f.db.exec("COMMIT");
  const before = await f.reader.getState();
  const all: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await f.reader.readFeed({ cursor, limit: 71 });
    all.push(...page.timeline.map(card => card.releaseSeq));
    cursor = page.nextCursor ?? undefined;
  } while (cursor && all.length <= 500);
  expect(all).toEqual(Array.from({ length: 500 }, (_, i) => 500 - i));
  expect(cursor).toBeUndefined();
  expect(await f.reader.getState()).toEqual(before);
});
