import { chmodSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { brokerConnectionLimit, brokerDeadlineMs, isReadBrokerRequest, readBrokerSocketEnv, readSocketBody, requestBytes,
  responseBytes, socketMode, validateSocketPath, type ReadBrokerRequest } from '../../lib/db/read-broker-protocol';
import { createReader, type PublicationReader } from '../../lib/db/reader';
import { DbError } from '../../lib/db/store';
import { decodeRefreshSecret } from '../../lib/feed/refresh';

function read(reader: PublicationReader, request: ReadBrokerRequest) {
  switch (request.op) {
    case 'getState': return reader.getState();
    case 'listCategories': return reader.listCategories();
    case 'getCategory': return reader.getCategory(request.slug);
    case 'getArticle': return reader.getArticle(request.slug, request.expectedVisibility);
    case 'readFeed': return reader.readFeed({ scope: request.scope, limit: request.limit, cursor: request.cursor }, request.now);
    case 'getChange': return reader.getChange(request.eventId);
  }
}

export async function startReadBroker({ filename, socketPath, cursorKey }: {
  filename: string; socketPath: string; cursorKey: Uint8Array;
}) {
  validateSocketPath(socketPath);
  if (cursorKey.byteLength < 32) throw new Error('Invalid publication cursor key');
  const key = Buffer.from(cursorKey);
  // Reopen for each operation so a restored authoritative file cannot leave an old handle in service.
  const open = () => createReader({ kind: 'local', filename }, { cursorKey: key });
  const initial = open();
  try { await initial.getState(); } finally { initial.close(); }

  const sockets = new Set<Socket>();
  const server = createServer({ allowHalfOpen: true }, socket => {
    sockets.add(socket);
    const deadline = performance.now() + brokerDeadlineMs;
    const expire = setTimeout(() => socket.destroy(), brokerDeadlineMs);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => { clearTimeout(expire); sockets.delete(socket); });

    const send = (body: { status: number; value?: unknown }) => {
      if (socket.destroyed || performance.now() >= deadline) { socket.destroy(); return; }
      const json = JSON.stringify(body);
      if (Buffer.byteLength(json) <= responseBytes && performance.now() < deadline) socket.end(json);
      else socket.destroy();
    };
    async function handle() {
      let input: unknown;
      try { input = await readSocketBody(socket, requestBytes); }
      catch { send({ status: 400 }); return; }
      if (socket.destroyed || performance.now() >= deadline) return;
      if (!isReadBrokerRequest(input, Date.now())) { send({ status: 400 }); return; }
      const reader = open();
      try {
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
    server.listen({ path: socketPath, backlog: brokerConnectionLimit }, () => {
      server.off('error', reject);
      resolve();
    });
  });

  let closing: Promise<void> | undefined;
  function close() {
    return closing ??= new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      for (const socket of sockets) socket.destroy();
    });
  }
  try { chmodSync(socketPath, socketMode); }
  catch (error) { await close(); throw error; }
  const wait = new Promise<void>((resolve, reject) => {
    server.once('close', resolve);
    server.once('error', reject);
  });
  return { close, wait };
}

export async function runReadBrokerCli(args: string[]) {
  const [fileFlag, filename] = args;
  const socketPath = process.env[readBrokerSocketEnv];
  if (args.length !== 2 || fileFlag !== '--file' || !filename || !socketPath) throw new Error('Invalid read broker configuration');
  const broker = await startReadBroker({ filename, socketPath, cursorKey: decodeRefreshSecret(process.env.DOBROVINKY_CURSOR_SECRET) });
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
