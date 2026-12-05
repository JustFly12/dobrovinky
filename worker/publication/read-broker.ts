import { chmodSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { isAbsolute, normalize } from 'node:path';
import { brokerConnectionLimit, brokerDeadlineMs, brokerResponseLimit, brokerUnavailable, configuredSocketOwner, effectiveSocketOwner,
  initialSocketMode, isReadBrokerRequest, readBrokerSocketEnv, readSocketBody, requestBytes, responseBytes, socketMode,
  uint, validOwnerId, validateBrokerSocket, validateSocketPath, type ReadBrokerMediaRequest, type ReadBrokerMediaValue,
  type ReadBrokerRequest } from '../../lib/db/read-broker-protocol';
import { createReader, type PublicationReader } from '../../lib/db/reader';
import { DbError } from '../../lib/db/store';
import { renditionByteCaps } from '../../lib/db/types';
import { decodeRefreshSecret } from '../../lib/feed/refresh';
import { verifyCompleteWebP } from '../../lib/images/delivery';
import { mediaPhysicalKey } from '../../lib/images/storage';
import { createLocalMediaStore } from '../images/local-store';

function read(reader: PublicationReader, request: Exclude<ReadBrokerRequest, ReadBrokerMediaRequest>) {
  switch (request.op) {
    case 'getState': return reader.getState();
    case 'listCategories': return reader.listCategories();
    case 'getCategory': return reader.getCategory(request.slug);
    case 'getArticle': return reader.getArticle(request.slug, request.expectedVisibility);
    case 'readFeed': return reader.readFeed({ scope: request.scope, limit: request.limit, cursor: request.cursor }, request.now);
    case 'getChange': return reader.getChange(request.eventId);
  }
}

type BrokerMediaConfig = { directory: string; bucket: string; ownerUid: number; mediaGroup: number };

function openBrokerMedia({ directory, bucket, ownerUid, mediaGroup }: BrokerMediaConfig) {
  if (!isAbsolute(directory) || normalize(directory) !== directory || directory === '/' || directory.endsWith('/') ||
    /[\u0000-\u001f\u007f]/.test(directory) || !uint(ownerUid, 0, 0xfffffffe) || !uint(mediaGroup, 0, 0xfffffffe)) {
    throw brokerUnavailable();
  }
  const { store } = createLocalMediaStore(directory, bucket, { ownerUid, mediaGroup });
  return async (reader: PublicationReader, { digest, role, method }: ReadBrokerMediaRequest,
    signal: AbortSignal): Promise<ReadBrokerMediaValue> => {
    const objectKey = mediaPhysicalKey(bucket, digest);
    const bytes = await reader.getPublishedMediaGrant({ digest, role, objectKey });
    if (bytes === null) return null;
    if (!uint(bytes, 20, renditionByteCaps[role])) throw brokerUnavailable();
    const body = await store.read({ key: objectKey, limit: bytes, signal });
    const verified = body?.byteLength === bytes && await verifyCompleteWebP(body, digest);
    if (!verified) throw brokerUnavailable();
    return method === 'HEAD' ? { bytes } : { bytes, body: Buffer.from(verified).toString('base64') };
  };
}

export async function startReadBroker({ filename, socketPath, cursorKey, media }: {
  filename: string; socketPath: string; cursorKey: Uint8Array; media?: BrokerMediaConfig;
}) {
  const owner = configuredSocketOwner();
  const effective = effectiveSocketOwner();
  if (owner.uid !== effective.uid || owner.gid !== effective.gid) throw brokerUnavailable();
  validateSocketPath(socketPath, owner);
  if (cursorKey.byteLength < 32) throw new Error('Invalid publication cursor key');
  const key = Buffer.from(cursorKey);
  // Reopen for each operation so a restored authoritative file cannot leave an old handle in service.
  const open = (brokerDeadline: number) => createReader({ kind: 'local', filename }, { cursorKey: key, brokerDeadline });
  const initial = open(performance.now() + brokerDeadlineMs);
  try { await initial.getState(); } finally { initial.close(); }
  const readMedia = media && openBrokerMedia(media);

  const sockets = new Set<Socket>();
  let activeMedia = 0;
  const server = createServer({ allowHalfOpen: true }, socket => {
    try { validateBrokerSocket(socketPath, owner); }
    catch { socket.destroy(); return; }
    sockets.add(socket);
    const deadline = performance.now() + brokerDeadlineMs;
    const controller = new AbortController();
    const expire = setTimeout(() => { controller.abort(); socket.destroy(); }, brokerDeadlineMs);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => { controller.abort(); clearTimeout(expire); sockets.delete(socket); });

    const send = (body: { status: number; value?: unknown }, limit = responseBytes) => {
      if (socket.destroyed || performance.now() >= deadline) { socket.destroy(); return; }
      const json = JSON.stringify(body);
      if (Buffer.byteLength(json) <= limit && performance.now() < deadline) socket.end(json);
      else socket.destroy();
    };
    async function handle() {
      let input: unknown;
      try { input = await readSocketBody(socket, requestBytes); }
      catch { send({ status: 400 }); return; }
      if (socket.destroyed || performance.now() >= deadline) return;
      if (!isReadBrokerRequest(input, Date.now())) { send({ status: 400 }); return; }
      const reader = open(deadline);
      try {
        if (input.op === 'getMedia') {
          if (!readMedia || activeMedia >= brokerConnectionLimit) throw brokerUnavailable();
          activeMedia++;
          try {
            const value = await readMedia(reader, input, controller.signal);
            send({ status: 200, value }, brokerResponseLimit(input));
          } finally { activeMedia--; }
          return;
        }
        send({ status: 200, value: await read(reader, input) });
      } catch (error) {
        if ((input.op !== 'readFeed' && input.op !== 'getArticle') || !(error instanceof DbError) ||
          (error.status !== 400 && error.status !== 409)) throw error;
        // Missing primary state is a service failure even when the underlying reader uses DbError.
        await reader.getState();
        send({ status: error.status });
      } finally { reader.close(); }
    }
    void handle().catch(() => send({ status: 503 }));
  });
  server.maxConnections = brokerConnectionLimit;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    // Exclusive Unix listen binds synchronously. Start owner-only before granting group access.
    const previousMask = process.umask(0o177);
    try {
      server.listen({ path: socketPath, backlog: brokerConnectionLimit, exclusive: true }, () => {
        server.off('error', reject);
        resolve();
      });
    } finally { process.umask(previousMask); }
  });

  let closing: Promise<void> | undefined;
  function close() {
    return closing ??= new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      for (const socket of sockets) socket.destroy();
    });
  }
  try {
    validateBrokerSocket(socketPath, owner, initialSocketMode);
    chmodSync(socketPath, socketMode);
    validateBrokerSocket(socketPath, owner);
  }
  catch (error) { await close(); throw error; }
  const wait = new Promise<void>((resolve, reject) => {
    server.once('close', resolve);
    server.once('error', reject);
  });
  return { close, wait };
}

function configuredBrokerMedia(): BrokerMediaConfig | undefined {
  const {
    DOBROVINKY_READ_BROKER_MEDIA_DIR: directory, DOBROVINKY_READ_BROKER_MEDIA_BUCKET: bucket,
    DOBROVINKY_READ_BROKER_MEDIA_OWNER_UID: uid, DOBROVINKY_READ_BROKER_MEDIA_GROUP_GID: gid,
  } = process.env;
  if ([directory, bucket, uid, gid].every(value => value === undefined)) return undefined;
  if (!directory || !bucket || !validOwnerId(uid) || !validOwnerId(gid)) throw brokerUnavailable();
  return { directory, bucket, ownerUid: Number(uid), mediaGroup: Number(gid) };
}

export async function runReadBrokerCli(args: string[]) {
  const [fileFlag, filename] = args;
  const socketPath = process.env[readBrokerSocketEnv];
  if (args.length !== 2 || fileFlag !== '--file' || !filename || !socketPath) throw new Error('Invalid read broker configuration');
  const broker = await startReadBroker({ filename, socketPath, cursorKey: decodeRefreshSecret(process.env.DOBROVINKY_CURSOR_SECRET),
    media: configuredBrokerMedia() });
  const stop = () => { void broker.close().catch(() => { process.exitCode = 1; }); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try { await broker.wait; }
  finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await broker.close();
  }
}
