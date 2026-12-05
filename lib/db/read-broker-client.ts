import { lstatSync } from 'node:fs';
import { createConnection } from 'node:net';
import type { FeedInput } from '../feed/assemble';
import { validateFeedCursor, type CursorScope } from '../feed/cursor';
import type { PublicationReader } from './reader';
import { brokerUnavailable, clientDeadlineMs, isIncarnation, readSocketBody, record, requestBytes, responseBytes,
  socketMode, uint, validateSocketPath, type ReadBrokerRequest } from './read-broker-protocol';
import { DbError } from './store';
import type { DbState } from './types';

export type WebPublicationReader = Pick<PublicationReader, 'getState' | 'listCategories' | 'getCategory' |
  'getArticle' | 'readFeed' | 'getChange' | 'validateFeedCursor' | 'close'>;

type ReadOperation = ReadBrokerRequest['op'];
type Result<Op extends ReadOperation> = Awaited<ReturnType<WebPublicationReader[Op]>>;
const maxClientRequests = 32;
let activeRequests = 0;

function isState(value: unknown) {
  return record(value) && isIncarnation(value.incarnation) && uint(value.visibilityEpoch) &&
    uint(value.revision) && uint(value.lastReleaseSeq) && (value.lastReleaseAt === null || uint(value.lastReleaseAt));
}

function isCategory(value: unknown): value is Record<string, unknown> {
  return record(value) && typeof value.id === 'string' && typeof value.slug === 'string' &&
    typeof value.label === 'string' && (value.parentId === null || typeof value.parentId === 'string');
}

function isReadResult(request: ReadBrokerRequest, value: unknown) {
  switch (request.op) {
    case 'getState': return isState(value);
    case 'listCategories': return Array.isArray(value) && value.length <= 500 && value.every(isCategory);
    case 'getCategory': return value === null || (isCategory(value) && value.slug === request.slug);
    case 'getArticle': return value === null || (record(value) && value.slug === request.slug && isCategory(value.category) &&
      record(value.image) && record(value.publisher) && record(value.czech) && (value.original === null || record(value.original)));
    case 'readFeed': return record(value) && isState(value.state) && Array.isArray(value.featured) &&
      Array.isArray(value.timeline) && Array.isArray(value.jokes) && (value.nextCursor === null || typeof value.nextCursor === 'string');
    case 'getChange': return value === null || (record(value) && value.id === request.eventId && isIncarnation(value.incarnation) &&
      uint(value.revision) && typeof value.kind === 'string' && Array.isArray(value.slugs) && Array.isArray(value.categoryIds));
  }
}

async function exchange<Request extends ReadBrokerRequest>(path: string, request: Request): Promise<Result<Request['op']>> {
  if (activeRequests >= maxClientRequests) throw brokerUnavailable();
  const body = JSON.stringify(request);
  if (Buffer.byteLength(body) > requestBytes) {
    if (request.op === 'readFeed' && request.cursor !== undefined && request.cursor.length > 4096) {
      throw new DbError('Invalid feed cursor.', 400);
    }
    throw brokerUnavailable();
  }
  activeRequests++;
  try {
    const deadline = performance.now() + clientDeadlineMs;
    const node = lstatSync(path);
    if (!node.isSocket() || (node.mode & 0o777) !== socketMode) throw brokerUnavailable();
    const socket = createConnection({ path });
    const timer = setTimeout(() => socket.destroy(brokerUnavailable()), deadline - performance.now());
    let response: unknown;
    try {
      socket.once('connect', () => socket.end(body));
      response = await readSocketBody(socket, responseBytes);
    } finally {
      clearTimeout(timer);
      socket.destroy();
    }
    if (performance.now() >= deadline) throw brokerUnavailable();
    if (record(response)) {
      if (response.status === 200 && Object.keys(response).length === 2 && isReadResult(request, response.value)) {
        return response.value as Result<Request['op']>;
      }
      if (Object.keys(response).length === 1 && (response.status === 400 || response.status === 409)) {
        throw new DbError('Publication request rejected', response.status);
      }
    }
    throw brokerUnavailable();
  } catch (error) {
    if (error instanceof DbError && (error.status === 400 || error.status === 409)) throw error;
    throw brokerUnavailable();
  } finally { activeRequests--; }
}

export function createReadBrokerClient(path: string, cursorKey: Uint8Array): WebPublicationReader {
  validateSocketPath(path);
  return {
    getState: () => exchange(path, { op: 'getState' }),
    listCategories: () => exchange(path, { op: 'listCategories' }),
    getCategory: slug => exchange(path, { op: 'getCategory', slug }),
    getArticle: async (slug, expected) => {
      const { incarnation, visibilityEpoch } = expected ?? await exchange(path, { op: 'getState' });
      return exchange(path, { op: 'getArticle', slug, expectedVisibility: { incarnation, visibilityEpoch } });
    },
    readFeed: ({ scope, cursor, limit }: FeedInput = {}, now = Date.now()) =>
      exchange(path, { op: 'readFeed', now, scope, cursor, limit }),
    getChange: eventId => exchange(path, { op: 'getChange', eventId }),
    validateFeedCursor: (token: string, scope: CursorScope | undefined, now: number, state: DbState) =>
      validateFeedCursor(token, cursorKey, scope, now, state),
    close: () => {}, // Each operation closes its socket before resolving.
  };
}
