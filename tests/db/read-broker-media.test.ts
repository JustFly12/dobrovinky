import { createHash, randomUUID } from 'node:crypto';
import { chmod, chown, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vitest';
import { createMigrator } from '../../lib/db/migrator';
import { readBrokerMedia } from '../../lib/db/read-broker-client';
import { createReader } from '../../lib/db/reader';
import { fixtureTime, offlineMediaOrigin } from '../../scripts/test/mobile-fixture';
import { publishedFixture } from '../../scripts/test/published-fixture';
import { startReadBroker } from '../../worker/publication/read-broker';

const base = 'https://reader.example.org/dobrovinky/media';
const routeBase = 'https://reader.example.org/media';
const cursorKey = Buffer.alloc(32, 83);
const cleanup: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function fixture() {
  const root = await mkdtemp('/tmp/dobrovinky-media-');
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const ownerUid = process.geteuid!();
  const mediaGroup = process.getegid!();
  if ((await lstat(root)).gid !== mediaGroup) await chown(root, ownerUid, mediaGroup);
  const filename = join(root, 'test.sqlite');
  const bucket = 'offline';
  const directory = join(root, bucket);
  const socketPath = join(root, 'reader.sock');
  await mkdir(directory, { mode: 0o750 });
  await chmod(directory, 0o2750);
  const clock = () => fixtureTime;
  const migrator = createMigrator({ kind: 'local', filename }, clock);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const fixture = await publishedFixture(filename, directory, clock, base);
  cleanup.push(fixture.close);
  const published = await fixture.schedule('public-picture', 'news-one');
  const held = await fixture.schedule('held-picture', 'news-two');
  await fixture.writer.publishReady(fixture.fence, { articleId: published.slug, expectedRevision: 1, policyVersion: 'fixture' });
  for (const { digest } of [...published.manifest, ...held.manifest]) await chmod(join(directory, digest + '.webp'), 0o640);

  for (const name of ['DOBROVINKY_LOCAL_MEDIA_DIR', 'DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN', 'DOBROVINKY_LOCAL_DB',
    'DOBROVINKY_LOCAL_FIXTURE_TIME', 'DOBROVINKY_READER_PRIMARY_URL', 'DOBROVINKY_READER_TOKEN',
    'DOBROVINKY_READ_BROKER_UID', 'DOBROVINKY_READ_BROKER_GID']) vi.stubEnv(name, undefined);
  vi.stubEnv('DOBROVINKY_READ_BROKER_MEDIA_BASE', base);
  vi.stubEnv('DOBROVINKY_READ_BROKER_SOCKET', socketPath);
  vi.stubEnv('DOBROVINKY_BUILD_BASE_PATH', '/dobrovinky');
  vi.resetModules();
  const route = await import('../../app/media/[digest]/[file]/route');
  const broker = await startReadBroker({ filename, socketPath, cursorKey, media: { directory: await realpath(root), bucket, ownerUid, mediaGroup } });
  cleanup.push(broker.close);
  const request = (digest: string, role: string, method: 'GET' | 'HEAD' = 'GET',
    url = `${routeBase}/${digest}/${role}.webp`, headers?: HeadersInit) =>
    route[method](new Request(url, { method, headers }), { params: Promise.resolve({ digest, file: role + '.webp' }) });
  return { ...fixture, published, held, directory, filename, socketPath, broker, request };
}

function rawRequest(path: string, input: unknown) {
  return new Promise<unknown>((resolve, reject) => {
    const socket = createConnection({ path });
    const chunks: Buffer[] = [];
    socket.on('error', reject);
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch (error) { reject(error); }
    });
    socket.on('connect', () => socket.end(JSON.stringify(input)));
  });
}

it('delivers only exact published pairs through the prefixed route and retains them after withdrawal', async () => {
  const { published, held, directory, filename, socketPath, writer, fence, request } = await fixture();
  const reader = createReader({ kind: 'local', filename });
  const image = (await reader.getArticle(published.slug))!.image;
  reader.close();
  const { renderedImage } = await import('../../lib/web/media');
  for (const { digest, role, bytes, url } of published.manifest) {
    const expected = await readFile(join(directory, digest + '.webp'));
    const get = await request(digest, role);
    expect(get.status).toBe(200);
    expect(get.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(get.headers.get('content-type')).toBe('image/webp');
    expect(get.headers.get('x-content-type-options')).toBe('nosniff');
    expect(get.headers.get('etag')).toBe(`"${digest}"`);
    expect(get.headers.get('content-length')).toBe(String(bytes));
    expect(Buffer.from(await get.arrayBuffer())).toEqual(expected);
    const head = await request(digest, role, 'HEAD');
    expect(head.status).toBe(200);
    expect([...head.headers]).toEqual([...get.headers]);
    expect(head.body).toBeNull();
    expect(await rawRequest(socketPath, { op: 'getMedia', digest, role, method: 'HEAD' }))
      .toEqual({ status: 200, value: { bytes } });
    expect(renderedImage(image, role)?.src).toBe(url);
  }
  const [{ digest, role }] = published.manifest;
  expect(renderedImage({ ...image, renditions: image.renditions.map(rendition => ({
    ...rendition, url: rendition.url.replace('/dobrovinky', ''),
  })) }, role)).toBeNull();
  const wrongRole = role === 'thumb' ? 'article-lead' : 'thumb';
  const heldPair = held.manifest.find(rendition => rendition.role === role)!;
  await chmod(join(directory, heldPair.digest + '.webp'), 0o600);
  for (const response of [await request(heldPair.digest, role), await request(digest, wrongRole), await request('f'.repeat(64), role)]) {
    expect(response.status).toBe(404);
    expect(response.body).toBeNull();
  }
  await writer.withdraw(fence, { requestId: randomUUID(), targetKind: 'article', targetId: published.slug,
    actor: 'fixture', reason: 'Broker media fixture withdrawal' });
  expect((await request(digest, role)).status).toBe(200);
});

it('honors conditional GET and HEAD only after the broker verifies the published object', async () => {
  const { broker, directory, published, held, request } = await fixture();
  const [{ digest, role }] = published.manifest;
  const [unpublished] = held.manifest;
  const etag = `"${digest}"`;
  for (const method of ['GET', 'HEAD'] as const) {
    for (const value of [etag, ` , "other,tag", W/${etag}, `, '*']) {
      const response = await request(digest, role, method, undefined, { 'If-None-Match': value });
      expect(response.status).toBe(304);
      expect(response.body).toBeNull();
      expect(response.headers.get('etag')).toBe(etag);
      expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      expect(response.headers.has('content-length')).toBe(false);
    }
    for (const value of ['"other"', `${etag}, broken`, `*, ${etag}`]) {
      expect((await request(digest, role, method, undefined, { 'If-None-Match': value })).status).toBe(200);
    }
    for (const value of ['*', `"${unpublished.digest}"`]) {
      const response = await request(unpublished.digest, unpublished.role, method, undefined, { 'If-None-Match': value });
      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toContain('no-store');
    }
  }
  await rm(join(directory, digest + '.webp'));
  expect((await request(digest, role, 'GET', undefined, { 'If-None-Match': etag })).status).toBe(503);
  await broker.close();
  const unavailable = await request(digest, role, 'HEAD', undefined, { 'If-None-Match': etag });
  expect(unavailable.status).toBe(503);
  expect(unavailable.headers.get('cache-control')).toContain('no-store');
});

it('does not deliver bytes from malformed paths, bad stores, or conflicting broker settings', async () => {
  const { broker, directory, filename, published, socketPath, request } = await fixture();
  const [{ digest, role }] = published.manifest;
  const canonical = `${routeBase}/${digest}/${role}.webp`;
  for (const url of [canonical + '?extra=true', canonical + '/', canonical.replace('/media', '/wrong'),
    canonical.replace('/media', '/dobrovinky/media'),
    canonical.replace(digest, '%' + digest.charCodeAt(0).toString(16) + digest.slice(1))]) {
    const response = await request(digest, role, 'GET', url);
    expect(response.status).toBe(404);
    expect(response.body).toBeNull();
  }
  expect((await request(digest, 'invalid')).status).toBe(404);
  const requestBody = { op: 'getMedia', digest, role, method: 'GET' };
  for (const invalid of [{ ...requestBody, method: 'PUT' }, { ...requestBody, objectKey: 'offline/private.webp' },
    { ...requestBody, role: 'invalid' }, { ...requestBody, digest: digest.toUpperCase() }]) {
    expect(await rawRequest(socketPath, invalid)).toEqual({ status: 400 });
  }

  const file = join(directory, digest + '.webp');
  const good = await readFile(file);
  const corrupt = Buffer.from(good);
  corrupt[corrupt.length - 1] ^= 1;
  for (const bytes of [corrupt, good.subarray(0, -2), Buffer.alloc(180_001)]) {
    await writeFile(file, bytes);
    for (const method of ['GET', 'HEAD'] as const) {
      const response = await request(digest, role, method);
      expect(response.status).toBe(503);
      expect(response.body).toBeNull();
    }
  }
  await writeFile(file, good);
  await chmod(file, 0o600);
  expect((await request(digest, role, 'HEAD')).status).toBe(503);
  await chmod(file, 0o640);
  const realFile = file + '.moved';
  await rename(file, realFile);
  expect((await request(digest, role)).status).toBe(503);
  await symlink(realFile, file);
  expect((await request(digest, role)).status).toBe(503);
  await rm(file);
  await rename(realFile, file);

  const corruptContainer = Buffer.from(good);
  corruptContainer.writeUInt32LE(good.length * 2, 16);
  const malformedDigest = createHash('sha256').update(corruptContainer).digest('hex');
  const malformedKey = 'offline/' + malformedDigest + '.webp';
  await writeFile(join(directory, malformedDigest + '.webp'), corruptContainer, { mode: 0o640 });
  // Simulate exactly recorded bytes from a damaged manifest whose hash is correct but RIFF chunk is incomplete.
  const db = new DatabaseSync(filename);
  try {
    db.prepare(`INSERT INTO stored_object (key,digest,bytes,state,created_at,verified_at)
      VALUES (?,?,?,'ready',?,?)`).run(malformedKey, malformedDigest, corruptContainer.length, fixtureTime, fixtureTime);
    db.prepare('INSERT INTO public_media_grant (digest,role,object_key,bytes) VALUES (?,?,?,?)')
      .run(malformedDigest, role, malformedKey, corruptContainer.length);
  } finally { db.close(); }
  expect((await request(malformedDigest, role, 'GET')).status).toBe(503);
  expect((await request(malformedDigest, role, 'HEAD')).status).toBe(503);

  vi.stubEnv('DOBROVINKY_READ_BROKER_MEDIA_BASE', base.replace('/dobrovinky', ''));
  expect((await request(digest, role)).status).toBe(503);
  vi.stubEnv('DOBROVINKY_READ_BROKER_MEDIA_BASE', base);
  vi.stubEnv('DOBROVINKY_LOCAL_DB', filename);
  vi.stubEnv('DOBROVINKY_LOCAL_MEDIA_DIR', directory);
  vi.stubEnv('DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN', offlineMediaOrigin);
  expect((await request(digest, role)).status).toBe(503);
  vi.stubEnv('DOBROVINKY_LOCAL_DB', undefined);
  vi.stubEnv('DOBROVINKY_LOCAL_MEDIA_DIR', undefined);
  vi.stubEnv('DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN', undefined);
  await broker.close();
  const unavailable = await request(digest, role);
  expect(unavailable.status).toBe(503);
  expect(unavailable.body).toBeNull();
});

it('rejects broker media replies with private fields, HEAD bodies, invalid base64 or oversized wire envelopes', async () => {
  const { broker, socketPath } = await fixture();
  await broker.close();
  let value: unknown;
  const server = createServer({ allowHalfOpen: true }, socket => {
    socket.resume();
    socket.once('end', () => socket.end(JSON.stringify({ status: 200, value })));
  });
  await new Promise<void>((ready, fail) => {
    server.once('error', fail);
    server.listen(socketPath, ready);
  });
  cleanup.push(() => new Promise<void>((ready, fail) => server.close(error => error ? fail(error) : ready())));
  await chmod(socketPath, 0o660);
  const input = { digest: 'a'.repeat(64), role: 'thumb' as const };
  const body = Buffer.alloc(20).toString('base64');
  for (const [method, reply] of [
    ['HEAD', { bytes: 20, privatePath: 'offline/private.webp' }],
    ['HEAD', { bytes: 20, body }],
    ['GET', { bytes: 20, body: body.replace(/=$/, '%') }],
    ['GET', { bytes: 20, body: 'a'.repeat(32_000) }],
  ] as const) {
    value = reply;
    await expect(readBrokerMedia(socketPath, { ...input, method })).rejects.toMatchObject({ status: 503 });
  }
});
