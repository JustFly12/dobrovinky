import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createReader } from '../../lib/db/reader';
import { createWriter } from '../../lib/db/writer';
import { encodeFeedCursor, type FeedCursor } from '../../lib/feed/cursor';
import { createRefreshRequest, refreshPath, verifyRefreshRequest } from '../../lib/feed/refresh';
import { runPublicationCli } from '../../worker/publication/cli';
import { bulkCategoryId, fixtureTime, makeMobileFixture, offlineMediaOrigin } from './mobile-fixture';
import { copyForMobileTest, nextProcess, processExit, startMobileTestServer } from './mobile-server';
import { publishedFixture } from './published-fixture';
import { checkPublicationImages, longHeadline } from './mobile-publication-browser';

const cursorKey = randomBytes(32), refreshKey = randomBytes(32);
const signedEndpoint = 'https://reader.example.org' + refreshPath;
const absolute = (url: string, path: string) => new URL(path.replaceAll('&amp;', '&'), url);
const storyCount = (html: string) => [...html.matchAll(/<article [^>]*data-story="true"/g)].length;
const released = (html: string) =>
  Array.from(html.matchAll(/<h2><a href="\/clanek\/offline-(\d+)">/g), match => Number(match[1]));
const jokePlaces = (html: string) =>
  [...html.matchAll(/data-story="true"|data-joke-card="true"/g)].flatMap((match, index) => match[0].includes('joke') ? [index] : []);
const next = (html: string) => /<a [^>]*rel="next"[^>]*href="([^"]+)"/.exec(html)?.[1];
const assertPrivate = (response: Response) => {
  assert.match(response.headers.get('cache-control') ?? '', /\bprivate\b/);
  assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/);
  assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
};

async function text(url: string, path: string, status = 200) {
  const response = await fetch(absolute(url, path), { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, status, `status for ${path.split('?')[0]}`);
  assertPrivate(response);
  return response.text();
}

async function loopbackPort() {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve); });
  const bound = listener.address();
  assert.ok(bound && typeof bound !== 'string');
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return bound.port;
}

async function withServer(app: string, db: string, media: string, run: (url: string) => Promise<void>) {
  const server = await startMobileTestServer(app, await loopbackPort(), { DOBROVINKY_LOCAL_DB: db,
    DOBROVINKY_LOCAL_FIXTURE_TIME: String(fixtureTime), DOBROVINKY_CURSOR_SECRET: cursorKey.toString('base64url'),
    DOBROVINKY_REFRESH_SECRET: refreshKey.toString('base64url'), DOBROVINKY_LOCAL_MEDIA_DIR: media,
    DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN: offlineMediaOrigin });
  try { await run(server.url); } finally { await server.stop(); }
}

function disposableSql(file: string, run: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(file);
  try { run(db); } finally { db.close(); }
}

async function publicationCase(app: string, directory: string) {
  const db = join(directory, 'publication.sqlite'), media = join(directory, 'publication-media');
  await makeMobileFixture(db, 'empty');
  await withServer(app, db, media, async url => {
    const empty = await text(url, '/');
    assert.equal(storyCount(empty), 0);
    assert.doesNotMatch(empty, /data-joke-card|data-section-secondary|data-suggested/);
    assert.match(empty, /Zatím tu nejsou žádné články/);
    await text(url, '/kategorie/veda', 404);

    const css = /href="([^"]*\/_next\/static\/[^"?]+\.css)"/.exec(empty)?.[1];
    assert.ok(css, 'production CSS URL');
    const asset = await fetch(absolute(url, css));
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('cache-control') ?? '', /\bimmutable\b/);
    await asset.arrayBuffer();

    let now = fixtureTime;
    const clock = () => now;
    const fixture = await publishedFixture(db, media, clock);
    const target = { kind: 'local' as const, filename: db };
    const primary = createReader(target);
    const send = async (request: Request) => fetch(url + refreshPath, { method: request.method, body: await request.arrayBuffer(),
      headers: request.headers, redirect: 'manual', signal: request.signal });
    try {
      const first = await fixture.schedule('first-release', 'news-one');
      assert.equal(storyCount(await text(url, '/')), 0);
      assert.equal(storyCount(await text(url, '/kategorie/veda')), 0);
      await text(url, '/clanek/first-release', 404); // warm a negative detail cache before release
      const denied = await fetch(url + refreshPath, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
      assert.equal(denied.status, 401);
      assertPrivate(denied);

      let committedEvent: { id: string; incarnation: string; revision: number } | undefined;
      const tick = await runPublicationCli(['release-tick', '--policy-version', 'fixture', '--file', db], {
        clock, env: { DOBROVINKY_REFRESH_URL: signedEndpoint, DOBROVINKY_REFRESH_SECRET: refreshKey.toString('base64url') },
        send: async request => {
          const wire = await verifyRefreshRequest(request.clone(), refreshKey, now);
          const change = await primary.getChange(wire.eventId);
          assert.equal(change?.revision, wire.revision, 'the event must already be committed before transport');
          if (change?.kind === 'release') committedEvent = change;
          const reply = await send(request);
          assert.equal(reply.status, 204);
          assertPrivate(reply);
          return reply;
        },
      });
      assert.equal(tick.status, 'finished');
      assert.ok('release' in tick && tick.release.status === 'released' && tick.release.id === first.slug);
      assert.ok('refresh' in tick && tick.refresh && tick.refresh.acknowledged >= 1 && tick.refresh.deferred === 0);
      assert.ok(committedEvent);
      assert.equal((await fixture.writer.listRefresh(now)).length, 0);

      const home = await text(url, '/');
      assert.equal(storyCount(home), 1);
      assert.match(home, /Syntetický redakční test first-release/);
      assert.match(home, /Zveřejněný český perex z uloženého překladu\./);
      assert.doesNotMatch(home, /Ukázkový obsah|data-joke-card|data-suggested/);
      assert.equal(storyCount(await text(url, '/kategorie/veda')), 1);
      assert.equal(storyCount(await text(url, '/kategorie/vesmir')), 1);
      const article = await text(url, '/clanek/first-release');
      for (const value of [first.headline, 'Druhý celý odstavec.', 'Druhý popisek fotografie.', 'Original first-release',
        'Second complete paragraph.', 'Second photo caption.', 'Místní testovací vydavatel', 'Testovací autorka',
        new Date(fixtureTime - 60_000).toISOString(), 'Český překlad původního článku.', 'https://publisher.example.org/first-release',
        'https://image.example.org/first-release', 'Místní testovací foto', 'Testovací fotograf', 'Ilustrační foto',
        'https://creativecommons.org/publicdomain/zero/1.0/']) assert.ok(article.includes(value), `missing article field: ${value}`);
      assert.doesNotMatch(article, /Fiktivní ukázkový článek/);
      const lead = first.manifest.find(rendition => rendition.role === 'article-lead')!;
      const mediaPath = `/media/${lead.digest}/article-lead.webp`;
      assert.ok(article.includes(mediaPath));
      assert.match(article, /width="864" height="486"/);
      const image = await fetch(url + mediaPath);
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/webp');
      assert.match(image.headers.get('cache-control') ?? '', /\bimmutable\b/);
      assert.match(image.headers.get('x-robots-tag') ?? '', /noindex/);
      assert.equal(createHash('sha256').update(Buffer.from(await image.arrayBuffer())).digest('hex'), lead.digest);
      const head = await fetch(url + mediaPath, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(head.headers.get('etag'), `"${lead.digest}"`);
      assert.equal(head.headers.get('content-type'), 'image/webp');
      assert.match(head.headers.get('cache-control') ?? '', /\bimmutable\b/);
      assert.equal((await head.arrayBuffer()).byteLength, 0);
      assert.equal((await fetch(url + mediaPath + '?unexpected=1')).status, 404);

      // Test-only projection edit at an unchanged revision isolates the cache effect
      // of a duplicate authenticated event from the revision key used on a release.
      disposableSql(db, sql => {
        sql.prepare(`UPDATE public_article SET headline='Sonda vyprázdnění cache',
          czech=json_set(czech,'$.headline','Sonda vyprázdnění cache') WHERE slug=?`).run(first.slug);
      });
      assert.ok((await text(url, '/clanek/first-release')).includes(first.headline), 'detail cache must be warm');
      const unknown = createRefreshRequest(signedEndpoint, { ...committedEvent, id: randomUUID() }, refreshKey, now);
      const mismatch = createRefreshRequest(signedEndpoint, { ...committedEvent, revision: committedEvent.revision + 1 }, refreshKey, now);
      const expired = createRefreshRequest(signedEndpoint, committedEvent, refreshKey, now - 300_001);
      const wrongKey = createRefreshRequest(signedEndpoint, committedEvent, cursorKey, now);
      for (const [request, expected] of [[unknown, 409], [mismatch, 409], [expired, 401], [wrongKey, 401]] as const) {
        const response = await send(request);
        assert.equal(response.status, expected);
        assertPrivate(response);
      }
      assert.ok((await text(url, '/clanek/first-release')).includes(first.headline), 'denied events must not evict');
      assert.equal((await send(createRefreshRequest(signedEndpoint, committedEvent, refreshKey, now))).status, 204);
      assert.match(await text(url, '/clanek/first-release'), /Sonda vyprázdnění cache/);

      await fixture.writer.withdraw(fixture.fence, { requestId: 'withdraw-first', actor: 'offline test',
        targetKind: 'article', targetId: first.slug, reason: 'Synthetic withdrawal' });
      assert.doesNotMatch(await text(url, '/clanek/first-release', 404), /Sonda vyprázdnění cache|original first-release/i);
      assert.equal(storyCount(await text(url, '/')), 0);
      assert.equal((await fetch(url + mediaPath, { method: 'HEAD' })).status, 200);

      now += 900_000;
      const second = await fixture.schedule('source-off-article', 'news-one', { headline: longHeadline, alt: 'Ilustrační vzor pro článek o plavbách' });
      assert.equal((await fixture.writer.releaseDue(fixture.fence, 'fixture')).status, 'released');
      now += 900_000;
      const survivor = await fixture.schedule('restore-survivor', 'news-two', { publisherImage: true, alt: 'Původní fotografie od vydavatele' });
      assert.equal((await fixture.writer.releaseDue(fixture.fence, 'fixture')).status, 'released');
      assert.ok((await text(url, '/clanek/source-off-article')).includes(longHeadline));
      if (process.argv.includes('--browser')) {
        await checkPublicationImages(url, 'current');
        disposableSql(db, sql => sql.exec(`BEGIN;
          UPDATE public_article SET image=json_remove(image,'$.illustrationCaption') WHERE slug='source-off-article';
          UPDATE site_state SET revision=revision+1;
          UPDATE public_state SET revision=revision+1; COMMIT;`));
        await checkPublicationImages(url, 'legacy');
      }
      assert.equal(storyCount(await text(url, '/')), 2);
      await fixture.writer.withdraw(fixture.fence, { requestId: 'source-off', actor: 'offline test',
        targetKind: 'source', targetId: 'news-one', reason: 'Synthetic source off' });
      assert.ok(!(await text(url, `/clanek/${second.slug}`, 404)).includes(longHeadline));
      assert.equal(storyCount(await text(url, '/')), 1);
      assert.equal(storyCount(await text(url, '/kategorie/veda')), 1);

      disposableSql(db, sql => sql.prepare(`UPDATE public_article SET headline='Původní bajty z cache',
        czech=json_set(czech,'$.headline','Původní bajty z cache') WHERE slug=?`).run(survivor.slug));
      assert.match(await text(url, `/clanek/${survivor.slug}`), /Původní bajty z cache/);
      const before = await primary.getState();
      const restored = await fixture.writer.beginRestoredIncarnation(fixture.fence);
      assert.notEqual(restored.incarnation, before.incarnation);
      assert.equal(restored.revision, before.revision);
      assert.equal(restored.visibilityEpoch, before.visibilityEpoch);
      assert.equal(restored.lastReleaseSeq, before.lastReleaseSeq);
      const restoredArticle = await text(url, `/clanek/${survivor.slug}`);
      assert.ok(restoredArticle.includes(survivor.headline));
      assert.doesNotMatch(restoredArticle, /Původní bajty z cache/);
      assert.equal((await send(createRefreshRequest(signedEndpoint, committedEvent, refreshKey, fixtureTime))).status, 409);
    } finally { primary.close(); fixture.close(); }

    // Warmed text must become inaccessible if the local primary disappears or lacks its state row.
    await rename(db, db + '.moved');
    for (const path of ['/', '/kategorie/veda', '/clanek/restore-survivor']) {
      assert.doesNotMatch(await text(url, path, 503), /Syntetický redakční test/);
    }
    await rename(db + '.moved', db);
    disposableSql(db, sql => sql.exec('DELETE FROM public_state'));
    await text(url, '/', 503);
    await text(url, '/clanek/restore-survivor', 503);
  });
  console.log('Production HTTP: 0 and 1 stories, private text, immutable assets and manifest media, publish/refresh, denied/replayed events, withdrawal, source-off, same-counter restore, primary failure.');
}

async function bulkCase(app: string, directory: string) {
  const db = join(directory, 'bulk.sqlite'), media = join(directory, 'bulk-media');
  await makeMobileFixture(db, 'bulk', media);
  await withServer(app, db, media, async url => {
    const first = await text(url, '/');
    assert.equal(storyCount(first), 43);
    assert.equal((first.match(/<p\b[^>]*\bdata-perex=/g) ?? []).length, 1);
    assert.match(first, /data-section-topics="true"><a href="\/kategorie\/zvirata">Zvířata<\/a>/);
    assert.doesNotMatch(first, /Ukázkový obsah|Kultura a města/);
    assert.deepEqual(jokePlaces(first), [4, 15]);
    const firstNext = next(first);
    assert.ok(firstNext);
    const category = '/kategorie/priroda';
    const categoryFirst = await text(url, category);
    assert.equal(storyCount(categoryFirst), 43);
    assert.doesNotMatch(categoryFirst, /data-joke-card/);
    const categoryNext = next(categoryFirst);
    assert.ok(categoryNext?.startsWith(category + '?cursor='));
    const categoryToken = absolute(url, categoryNext!).searchParams.get('cursor')!;
    const categoryPayload = JSON.parse(Buffer.from(categoryToken.split('.')[0], 'base64url').toString()) as FeedCursor;
    const idOnly = encodeFeedCursor({ ...categoryPayload, categorySlug: undefined }, cursorKey);
    assert.equal(storyCount(await text(url, category + '?cursor=' + idOnly)), 43);
    for (const path of ['/?cursor=invalid', '/?cursor=', '/?cursor=one&cursor=two', category + firstNext.slice(1)]) {
      await text(url, path, 400);
    }
    await text(url, '/kategorie/neznama', 404);
    await text(url, '/kategorie/neznama?cursor=invalid', 400);
    const token = absolute(url, firstNext).searchParams.get('cursor')!;
    const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()) as FeedCursor;
    const old = encodeFeedCursor({ ...payload, expiresAt: fixtureTime }, cursorKey);
    assert.match(await text(url, '/?cursor=' + old, 409), /href="\/">Zobrazit nejnovější články/);

    const seen: number[] = [];
    let path = '/', pages = 0;
    do {
      assert.ok(++pages <= 12, 'continuation loop bound');
      const html = path === '/' ? first : await text(url, path);
      if (pages > 1) assert.doesNotMatch(html, /data-joke-card|<p\b[^>]*\bdata-perex=/);
      seen.push(...released(html));
      path = next(html) ?? '';
    } while (path);
    assert.equal(pages, 12);
    assert.deepEqual(seen, Array.from({ length: 500 }, (_, i) => 500 - i));
    await text(url, firstNext); // ensure the continuation can be served from the bounded cache
    disposableSql(db, sql => sql.exec('UPDATE public_state SET visibility_epoch=visibility_epoch+1'));
    await text(url, firstNext, 409);
    disposableSql(db, sql => sql.prepare('UPDATE public_state SET visibility_epoch=visibility_epoch-1,incarnation=?').run(randomBytes(16).toString('hex')));
    await text(url, firstNext, 409);

    const retiringPath = '/kategorie/zvirata';
    const retiringNext = next(await text(url, retiringPath));
    assert.ok(retiringNext);
    await text(url, retiringNext);

    disposableSql(db, sql => {
      sql.prepare('INSERT INTO public_feature_snapshot VALUES (?)').run(fixtureTime);
      sql.prepare('INSERT INTO public_feature VALUES (?,0,?)').run(fixtureTime, 'offline-70');
      sql.prepare('INSERT INTO public_feature VALUES (?,1,?)').run(fixtureTime, 'offline-300');
      sql.exec('UPDATE public_state SET revision=revision+1');
    });
    assert.deepEqual(released(await text(url, '/')).slice(0, 6), [70, 300, 500, 499, 498, 497]);

    // Fill the first scan with the same image. Only four stories can display,
    // so the second joke must be placed after the tenth story on the next page.
    disposableSql(db, sql => {
      sql.exec(`BEGIN; DELETE FROM public_feature; DELETE FROM public_feature_snapshot;
        UPDATE public_article SET image=(SELECT image FROM public_article WHERE release_seq=497)
          WHERE release_seq BETWEEN 11 AND 496;
        WITH RECURSIVE repetitions(seq) AS (VALUES (501) UNION ALL SELECT seq + 1 FROM repetitions WHERE seq < 510)
        INSERT INTO public_article (id,slug,category_id,release_seq,released_at,headline,perex,image,publisher,czech,delivery_verified)
          SELECT 'repeat-' || seq,'repeat-' || seq,category_id,seq,released_at,headline,perex,image,publisher,czech,delivery_verified
          FROM public_article CROSS JOIN repetitions WHERE release_seq=497;
        UPDATE public_state SET revision=revision+1,last_release_seq=510; COMMIT;`);
    });
    const short = await text(url, '/');
    assert.equal(storyCount(short), 4);
    assert.deepEqual(jokePlaces(short), [4]);
    const continuation = next(short);
    assert.ok(continuation);
    const tail = await text(url, continuation);
    assert.equal(storyCount(tail), 10);
    assert.deepEqual(jokePlaces(tail), [10]);

    // Bulk uses synthetic public projections. Set up the matching private category
    // and remove its disposable stories before the normal writer retirement.
    disposableSql(db, sql => {
      sql.exec(`BEGIN; DELETE FROM public_category_member; DELETE FROM public_article;
        INSERT INTO category VALUES ('priroda','priroda','Příroda',NULL,1);
        UPDATE site_state SET (incarnation,revision,visibility_epoch,last_release_seq,last_release_at) =
          (SELECT incarnation,revision,visibility_epoch,last_release_seq,last_release_at FROM public_state);`);
      sql.prepare(`INSERT INTO category VALUES (?, 'zvirata', 'Zvířata', 'priroda', 1)`).run(bulkCategoryId);
      sql.exec('COMMIT');
    });
    const writer = createWriter({ kind: 'local', filename: db }, { clock: () => fixtureTime });
    try {
      const fence = await writer.claim({ job: 'retire-test-category', owner: 'test', dueAt: fixtureTime, ttlMs: 60_000 });
      assert.ok(fence);
      assert.equal(await writer.putCategory(fence, { id: bulkCategoryId, slug: 'zvirata', label: 'Zvířata',
        parentId: 'priroda', active: false }), true);
    } finally { writer.close(); }
    const retired = await text(url, retiringNext, 409);
    assert.match(retired, /href="\/">Zobrazit nejnovější články/);
    assert.doesNotMatch(retired, /Syntetický testovací článek/);
    await text(url, retiringPath, 404);
    await text(url, retiringNext.replace(retiringPath, '/kategorie/jina'), 400);
    await text(url, retiringPath + '?cursor=invalid', 400);
  });
  console.log('Production HTTP: 500 stories in release order across 12 pages, featured order, scoped category, joke slots across a scan-limited continuation, invalid/expired/stale/scope-mismatched cursors.');
}

void (async () => {
  const workspace = await copyForMobileTest();
  try {
    assert.equal(await processExit(nextProcess(workspace.app, ['build', '--webpack'])), 0);
    await publicationCase(workspace.app, workspace.directory);
    await bulkCase(workspace.app, workspace.directory);
  } finally { await workspace.cleanup(); }
})();
