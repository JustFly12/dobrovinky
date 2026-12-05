import { randomUUID } from 'node:crypto';
import { chmodSync, chownSync, lstatSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';
import { DbError } from '../../lib/db/store';
import type { PublicArticle } from '../../lib/db/types';
import { createWriter } from '../../lib/db/writer';
import { openWebReader } from '../../lib/db/web-reader';
import { expireTextCache, preflightText, readMobileText } from '../../lib/web/reader';
import { proxy } from '../../proxy';
import { fixtureTime, makeMobileFixture, offlineMediaOrigin } from '../../scripts/test/mobile-fixture';
import { publishedFixture } from '../../scripts/test/published-fixture';
import { startReadBroker } from '../../worker/publication/read-broker';

const cursorKey = Buffer.alloc(32, 57);
const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  expireTextCache();
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function fixture(start = true, mode: 'visual' | 'empty' = 'visual') {
  const dir = mkdtempSync('/tmp/dobrovinky-broker-');
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  // macOS may inherit /tmp's group instead of the broker's effective group.
  if (lstatSync(dir).gid !== process.getegid!()) chownSync(dir, process.geteuid!(), process.getegid!());
  const filename = join(dir, 'fixture.sqlite');
  const socketPath = join(dir, 'reader.sock');
  await makeMobileFixture(filename, mode);
  for (const variable of ['DOBROVINKY_LOCAL_DB', 'DOBROVINKY_LOCAL_FIXTURE_TIME', 'DOBROVINKY_READER_PRIMARY_URL',
    'DOBROVINKY_READER_TOKEN', 'DOBROVINKY_READ_BROKER_UID', 'DOBROVINKY_READ_BROKER_GID']) vi.stubEnv(variable, undefined);
  vi.stubEnv('DOBROVINKY_CURSOR_SECRET', cursorKey.toString('base64url'));
  vi.stubEnv('DOBROVINKY_READ_BROKER_SOCKET', start ? socketPath : undefined);
  if (!start) return { filename, socketPath, stop: undefined };
  const broker = await startReadBroker({ filename, socketPath, cursorKey });
  cleanup.push(broker.close);
  return { filename, socketPath, stop: broker.close };
}

function rawRequest(path: string, value: string) {
  return new Promise<unknown>((resolve, reject) => {
    const socket = createConnection({ path });
    const chunks: Buffer[] = [];
    socket.on('error', reject);
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch (error) { reject(error); }
    });
    socket.on('connect', () => socket.end(value));
  });
}

it('serves the mobile public DTOs and committed refresh identities through a restricted Unix socket', async () => {
  const { filename, socketPath } = await fixture();
  expect(lstatSync(socketPath).mode & 0o777).toBe(0o660);
  const article = await readMobileText({ kind: 'article', slug: 'demo-02' });
  expect(article).toMatchObject({ kind: 'article', article: { slug: 'demo-02', czech: { language: 'cs' } } });
  expect(await readMobileText({ kind: 'category', slug: 'priroda' })).toMatchObject({ kind: 'category',
    category: { slug: 'priroda' }, feed: { state: { revision: 1 } } });
  expect(await readMobileText({ kind: 'home' })).toMatchObject({ kind: 'home', feed: { state: { lastReleaseSeq: 43 } } });
  const reader = openWebReader();
  try {
    const eventId = randomUUID();
    const state = await reader.getState();
    const db = new DatabaseSync(filename);
    try {
      db.prepare(`INSERT INTO public_change(id,incarnation,revision,kind,slugs,categories)
        VALUES (?,?,1,'release','["demo-02"]','[]')`).run(eventId, state.incarnation);
    } finally { db.close(); }
    expect(await reader.getChange(eventId)).toMatchObject({ id: eventId, slugs: ['demo-02'] });
    expect(await reader.getChange(randomUUID())).toBeNull();
  } finally { reader.close(); }
});

it('rejects unknown operations, extra fields and non-public identifiers', async () => {
  const { socketPath } = await fixture();
  for (const request of [{ op: 'scanCards' }, { op: 'withdraw' }, { op: 'getState', sql: 'SELECT 1' },
    { op: 'getArticle', slug: '../fixture.sqlite' }, { op: 'readFeed', now: Date.now(), limit: 101 },
    { op: 'readFeed', now: 0 }, { op: 'getChange', eventId: 'private-id' }]) {
    expect(await rawRequest(socketPath, JSON.stringify(request))).toEqual({ status: 400 });
  }
});

it('keeps existing cursor scope and invalidation semantics across a writer withdrawal and restore', async () => {
  const { filename } = await fixture(true, 'empty');
  let now = fixtureTime;
  const clock = () => now;
  const { writer, fence, close, schedule } = await publishedFixture(filename, join(dirname(filename), 'media'), clock);
  let writerOpen = true;
  try {
    for (const [slug, source] of [['keep-story', 'news-one'], ['remove-story', 'news-two']]) {
      await schedule(slug, source);
      await writer.publishReady(fence, { articleId: slug, expectedRevision: 1, policyVersion: 'fixture' });
      now += 900_000;
    }
    const reader = openWebReader();
    cleanup.push(reader.close);
    const scope = { categoryId: 'parent-not-slug', categorySlug: 'veda' };
    const { nextCursor } = await reader.readFeed({ limit: 1, scope });
    expect(nextCursor).toBeTypeOf('string');
    const request = { kind: 'category' as const, slug: 'veda', cursor: nextCursor! };
    await expect(preflightText(request)).resolves.toBeUndefined();
    await expect(preflightText({ kind: 'home', cursor: nextCursor! })).rejects.toMatchObject({ status: 400 });
    expect((await proxy(new NextRequest(`http://localhost/?cursor=${nextCursor}`))).status).toBe(400);
    await expect(reader.readFeed({ cursor: 'invalid' })).rejects.toMatchObject({ status: 400 });
    const articleRequest = { kind: 'article' as const, slug: 'remove-story' };
    expect(await readMobileText(articleRequest)).toMatchObject({ kind: 'article', article: { original: { language: 'en' } } });
    const before = await reader.getState();
    const restored = `${filename}.restored`;
    const source = new DatabaseSync(filename, { readOnly: true });
    try { await backup(source, restored); } finally { source.close(); }
    const intent = { requestId: randomUUID(), actor: 'fixture', targetKind: 'article' as const,
      targetId: 'remove-story', reason: 'Local broker withdrawal fixture' };
    const receipt = await writer.withdraw(fence, intent);
    await expect(reader.getChange(receipt.eventId)).resolves.toMatchObject({ kind: 'withdraw', slugs: ['remove-story'] });
    await expect(readMobileText(articleRequest)).resolves.toBeNull();
    await expect(preflightText(request)).rejects.toMatchObject({ status: 409 });
    expect((await proxy(new NextRequest(`http://localhost/kategorie/veda?cursor=${nextCursor}`))).status).toBe(409);
    await expect(reader.readFeed({ cursor: nextCursor!, scope })).rejects.toMatchObject({ status: 409 });
    writerOpen = false;
    close();

    const restoredWriter = createWriter({ kind: 'local', filename: restored }, { clock, mediaDeliveryOrigin: offlineMediaOrigin });
    try {
      const restoreFence = await restoredWriter.claim({ job: 'restore', dueAt: now, owner: 'fixture', ttlMs: 60_000 });
      await restoredWriter.beginRestoredIncarnation(restoreFence!, { withdrawals: [intent] });
    } finally { restoredWriter.close(); }
    renameSync(restored, filename);
    expect((await reader.getState()).incarnation).not.toEqual(before.incarnation);
    await expect(preflightText(request)).rejects.toMatchObject({ status: 409 });
    await expect(readMobileText(request)).rejects.toMatchObject({ status: 409 });
    await expect(readMobileText(articleRequest)).resolves.toBeNull();
  } finally { if (writerOpen) close(); }
});

it('fails closed even after warming the text cache when the broker stops or its socket is invalid', async () => {
  const { socketPath, stop } = await fixture();
  const request = { kind: 'article' as const, slug: 'demo-02' };
  expect(await readMobileText(request)).toMatchObject({ kind: 'article' });
  await stop!();
  await expect(preflightText(request)).rejects.toMatchObject({ status: 503 });
  expect((await proxy(new NextRequest('http://localhost/clanek/demo-02'))).status).toBe(503);
  await expect(readMobileText(request)).rejects.toMatchObject({ status: 503 });
  writeFileSync(socketPath, 'not a socket', { mode: 0o660 });
  await expect(preflightText(request)).rejects.toMatchObject({ status: 503 });
  for (const invalid of ['', 'relative.sock', 'http://127.0.0.1:7777']) {
    vi.stubEnv('DOBROVINKY_READ_BROKER_SOCKET', invalid);
    await expect(preflightText(request)).rejects.toMatchObject({ status: 503 });
  }
});

it('keeps the existing local database and fixture clock when the setting is unset', async () => {
  const { filename, socketPath } = await fixture(false);
  vi.stubEnv('DOBROVINKY_LOCAL_DB', filename);
  vi.stubEnv('DOBROVINKY_LOCAL_FIXTURE_TIME', '1795953600000');
  const request = { kind: 'home' as const };
  expect(await readMobileText(request)).toMatchObject({ kind: 'home', feed: { state: { lastReleaseSeq: 43 } } });
  vi.stubEnv('DOBROVINKY_READ_BROKER_SOCKET', socketPath);
  await expect(readMobileText(request)).rejects.toMatchObject({ status: 503 });
});

it('rejects a socket owned by an identity other than the configured broker', async () => {
  const { filename, socketPath } = await fixture();
  const { uid, gid } = lstatSync(socketPath);
  for (const [expectedUid, expectedGid] of [[uid + 1, gid], [uid, gid + 1]]) {
    vi.stubEnv('DOBROVINKY_READ_BROKER_UID', String(expectedUid));
    vi.stubEnv('DOBROVINKY_READ_BROKER_GID', String(expectedGid));
    await expect(preflightText({ kind: 'home' })).rejects.toMatchObject({ status: 503 });
    const startup = startReadBroker({ filename, socketPath: join(dirname(socketPath), 'second.sock'), cursorKey });
    await expect(startup.then(broker => broker.close())).rejects.toMatchObject({ status: 503 });
  }
  vi.stubEnv('DOBROVINKY_READ_BROKER_UID', String(uid));
  vi.stubEnv('DOBROVINKY_READ_BROKER_GID', String(gid));
  chmodSync(dirname(socketPath), 0o710);
  await expect(preflightText({ kind: 'home' })).resolves.toBeUndefined();
});

it('rejects new connections on both ends when the socket mode drifts', async () => {
  const { socketPath } = await fixture();
  chmodSync(socketPath, 0o666);
  await expect(openWebReader().getState()).rejects.toHaveProperty('status', 503);
  await expect(rawRequest(socketPath, '{"op":"getState"}')).rejects.toBeInstanceOf(Error);
  chmodSync(socketPath, 0o660);
  await expect(rawRequest(socketPath, '{"op":"getState"}')).resolves.toMatchObject({ status: 200 });
});

it('returns unavailable promptly for a real SQLite exclusive lock and recovers after release', async () => {
  const { filename, socketPath } = await fixture(true, 'empty');
  const locker = new DatabaseSync(filename);
  try {
    locker.exec('PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE');
    const started = performance.now();
    await expect(rawRequest(socketPath, '{"op":"getState"}')).resolves.toEqual({ status: 503 });
    expect(performance.now() - started).toBeLessThan(750);
    locker.exec('ROLLBACK');
    await expect(rawRequest(socketPath, '{"op":"getState"}')).resolves.toMatchObject({ status: 200 });
  } finally { locker.close(); }
}, 8_000);

it('rejects malformed nested DTOs as service errors over a valid socket', async () => {
  const { filename } = await fixture();
  const reader = openWebReader();
  const state = await reader.getState();
  const article = (await reader.getArticle('demo-02', state))!;
  const feed = await reader.readFeed();
  expect(feed.timeline.length).toBeGreaterThan(0);
  const changeId = randomUUID();
  const db = new DatabaseSync(filename);
  async function expectUnavailable(pending: Promise<unknown>) {
    await expect(pending).rejects.toBeInstanceOf(DbError);
    await expect(pending).rejects.toHaveProperty('status', 503);
  }
  try {
    for (const [column, value] of [
      ['image', { ...article.image, renditions: [{ ...article.image.renditions[0], width: 'wide' }] }],
      ['czech', { ...article.czech, paragraphs: [false] }],
      ['original', { ...article.czech, language: 42 }],
      ['publisher', { ...article.publisher, byline: 42 }],
    ] as const) {
      db.prepare(`UPDATE public_article SET ${column}=? WHERE slug=?`).run(JSON.stringify(value), article.slug);
      await expectUnavailable(reader.getArticle(article.slug, state));
      const original = article[column];
      db.prepare(`UPDATE public_article SET ${column}=? WHERE slug=?`).run(original === null ? null : JSON.stringify(original), article.slug);
    }
    db.prepare('UPDATE public_article SET image=? WHERE slug=?')
      .run(JSON.stringify({ ...feed.timeline[0].image, credit: 42 }), feed.timeline[0].slug);
    await expectUnavailable(reader.readFeed());
    db.prepare(`INSERT INTO public_change(id,incarnation,revision,kind,slugs,categories)
      VALUES (?,?,1,'release','[false]','[]')`).run(changeId, state.incarnation);
    await expectUnavailable(reader.getChange(changeId));
  } finally { db.close(); reader.close(); }
});

const outOfDateRange = 8_640_000_000_000_001;

it.each([
  ['empty image renditions', article => ['image', { ...article.image, renditions: [] }]],
  ['missing article lead', article => ['image', { ...article.image,
    renditions: article.image.renditions.filter(rendition => rendition.role !== 'article-lead') }]],
  ['blank headline', article => ['czech', { ...article.czech, headline: '  ' }]],
  ['empty Czech body', article => ['czech', { ...article.czech, paragraphs: [] }]],
  ['blank Czech paragraph', article => ['czech', { ...article.czech, paragraphs: [' \n '] }]],
  ['foreign Czech version', article => ['czech', { ...article.czech, language: 'en' }]],
  ['unrepresentable publisher date', article => ['publisher', { ...article.publisher, publishedAt: -outOfDateRange }]],
] satisfies Array<[string, (article: PublicArticle) => [keyof PublicArticle, unknown]]>)('rejects an article with %s at the broker boundary', async (_label, corruption) => {
  const { filename } = await fixture();
  const reader = openWebReader();
  const db = new DatabaseSync(filename);
  try {
    const slug = 'demo-02';
    const article = (await reader.getArticle(slug))!;
    const [column, value] = corruption(article);
    db.prepare(`UPDATE public_article SET ${column}=? WHERE slug=?`).run(JSON.stringify(value), slug);
    await expect(reader.getArticle(slug)).rejects.toMatchObject({ status: 503 });
    await expect(readMobileText({ kind: 'article', slug })).rejects.toMatchObject({ status: 503 });
  } finally { db.close(); reader.close(); }
});

it('validates legacy translation pairing and accepts shortened and native editions with historic publisher dates', async () => {
  const { filename } = await fixture();
  const reader = openWebReader();
  const db = new DatabaseSync(filename);
  try {
    const slug = 'demo-02';
    const article = (await reader.getArticle(slug))!;
    expect(article.original).toMatchObject({ language: 'en' });
    const original = article.original!;
    expect(article.czech.paragraphs).toHaveLength(original.paragraphs.length);
    const updateOriginal = db.prepare('UPDATE public_article SET original=? WHERE slug=?');
    for (const invalid of [{ ...original, language: 'cs-CZ' }, { ...original, captions: [] }]) {
      updateOriginal.run(JSON.stringify(invalid), slug);
      await expect(reader.getArticle(slug)).rejects.toMatchObject({ status: 503 });
    }
    updateOriginal.run(JSON.stringify(original), slug);
    const setNotice = db.prepare('UPDATE public_article SET translation_notice=? WHERE slug=?');
    setNotice.run(' \n ', slug);
    await expect(reader.getArticle(slug)).rejects.toMatchObject({ status: 503 });
    setNotice.run(article.translationNotice, slug);

    expect(original.paragraphs.length).toBeGreaterThan(1);
    const czech = { ...article.czech, paragraphs: article.czech.paragraphs.slice(0, 1) };
    const publishedAt = Date.UTC(1950, 0, 1);
    db.prepare('UPDATE public_article SET czech=?, publisher=? WHERE slug=?')
      .run(JSON.stringify(czech), JSON.stringify({ ...article.publisher, publishedAt }), slug);
    await expect(reader.getArticle(slug)).rejects.toMatchObject({ status: 503 });
    db.prepare("UPDATE public_article SET edition_scope='shortened', translation_notice='' WHERE slug=?").run(slug);
    await expect(reader.getArticle(slug)).resolves.toMatchObject({ czech, original, editionScope: 'shortened',
      publisher: { publishedAt } });
    const native = { ...czech, language: 'cs-CZ' };
    db.prepare('UPDATE public_article SET czech=?,original=NULL,translation_notice=NULL WHERE slug=?').run(JSON.stringify(native), slug);
    await expect(reader.getArticle(slug)).resolves.toMatchObject({ czech: native, original: null, editionScope: 'shortened',
      translationNotice: null, publisher: { publishedAt } });
  } finally { db.close(); reader.close(); }
});

it('accepts a paginated feed and rejects a continuation with an unrenderable release date or image', async () => {
  const { filename } = await fixture();
  const reader = openWebReader();
  const db = new DatabaseSync(filename);
  try {
    const now = Date.now();
    const first = await reader.readFeed({ limit: 8 }, now);
    expect(first.nextCursor).toBeTypeOf('string');
    const next = { limit: 2, cursor: first.nextCursor! };
    const continuation = await reader.readFeed(next, now);
    expect(continuation.storiesBefore).toBe(8);
    expect(continuation.timeline).toHaveLength(2);
    const [card] = continuation.timeline;
    db.prepare('UPDATE public_article SET released_at=? WHERE slug=?').run(outOfDateRange, card.slug);
    await expect(reader.readFeed(next, now)).rejects.toMatchObject({ status: 503 });
    db.prepare('UPDATE public_article SET released_at=?,image=? WHERE slug=?')
      .run(card.releasedAt, JSON.stringify({ ...card.image, renditions: card.image.renditions.filter(rendition => rendition.role !== 'thumb') }), card.slug);
    await expect(reader.readFeed(next, now)).rejects.toMatchObject({ status: 503 });
  } finally { db.close(); reader.close(); }
});

it('drops oversized or incomplete requests and remains available to other callers', async () => {
  const { socketPath } = await fixture();
  await expect(rawRequest(socketPath, ' '.repeat(8193))).rejects.toBeInstanceOf(Error);
  const incomplete = createConnection({ path: socketPath });
  try {
    const closed = new Promise<void>((resolve, reject) => {
      incomplete.once('close', () => resolve());
      incomplete.once('error', reject);
    });
    incomplete.write('{');
    await expect(preflightText({ kind: 'home' })).resolves.toBeUndefined();
    await closed;
    await expect(preflightText({ kind: 'home' })).resolves.toBeUndefined();
  } finally { incomplete.destroy(); }
});

it('rejects a connection beyond the broker concurrency limit and accepts one when space frees up', async () => {
  const { socketPath } = await fixture();
  const sockets = Array.from({ length: 16 }, () => createConnection({ path: socketPath }));
  try {
    await Promise.all(sockets.map(socket => new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    })));
    await expect(preflightText({ kind: 'home' })).rejects.toMatchObject({ status: 503 });
    // Let the broker observe a completed exchange before opening a replacement connection.
    const finished = new Promise<void>((resolve, reject) => {
      sockets[0].resume().once('end', resolve).once('error', reject);
    });
    sockets[0].end('{"op":"getState"}');
    await finished;
    for (const socket of sockets) socket.destroy();
    await expect(preflightText({ kind: 'home' })).resolves.toBeUndefined();
  } finally { for (const socket of sockets) socket.destroy(); }
});

it('fails closed on a malformed or unresponsive service at the configured socket', async () => {
  const { socketPath } = await fixture(false);
  vi.stubEnv('DOBROVINKY_READ_BROKER_SOCKET', socketPath);
  const peer = createServer({ allowHalfOpen: true }, socket => {
    socket.resume();
    socket.once('end', () => {
      if (reply !== undefined) socket.end(reply);
    });
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  let reply: string | undefined = '{"status":200,"value":{}}';
  const sockets = new Set<ReturnType<typeof createConnection>>();
  await new Promise<void>((resolve, reject) => {
    peer.once('error', reject);
    peer.listen(socketPath, resolve);
  });
  cleanup.push(() => new Promise<void>((resolve, reject) => {
    peer.close(error => error ? reject(error) : resolve());
    for (const socket of sockets) socket.destroy();
  }));
  chmodSync(socketPath, 0o660);
  const request = { kind: 'home' as const };
  await expect(preflightText(request)).rejects.toMatchObject({ status: 503 });
  reply = JSON.stringify({ status: 200, value: {
    state: { incarnation: '0'.repeat(32), visibilityEpoch: 0, revision: 1, lastReleaseSeq: 4, lastReleaseAt: 1 },
    snapshotRevision: 1, storiesBefore: 0, head: 4, featureHour: 0, jokeBucket: 0, jokeRevision: 1,
    featured: [], timeline: [], nextCursor: null,
    jokes: [{ afterStory: 4, joke: { id: 'joke', text: 'Fixture', label: 'Fixture source', attributionUrl: false } }],
  } });
  await expect(openWebReader().readFeed()).rejects.toHaveProperty('status', 503);
  reply = undefined;
  await expect(preflightText(request)).rejects.toMatchObject({ status: 503 });
});
