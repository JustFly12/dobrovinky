import { createConnection } from 'node:net';
import type { FeedInput } from '../feed/assemble';
import { validateFeedCursor, type CursorScope } from '../feed/cursor';
import { isPublicSlug } from '../web/http';
import type { PublicationReader } from './reader';
import { brokerUnavailable, clientDeadlineMs, configuredSocketOwner, isIncarnation, readSocketBody, record, requestBytes,
  responseBytes, uint, validateBrokerSocket, validateSocketPath, type ReadBrokerRequest } from './read-broker-protocol';
import { DbError } from './store';
import { illustrativeImageCaption, renditionRoles, type DbState, type RefreshKind } from './types';

export type WebPublicationReader = Pick<PublicationReader, 'getState' | 'listCategories' | 'getCategory' |
  'getArticle' | 'readFeed' | 'getChange' | 'validateFeedCursor' | 'close'>;

type ReadOperation = ReadBrokerRequest['op'];
type Result<Op extends ReadOperation> = Awaited<ReturnType<WebPublicationReader[Op]>>;
const maxClientRequests = 32;
let activeRequests = 0;
const changeKinds = { release: true, withdraw: true, 'source-off': true, 'publisher-off': true,
  feature: true, categories: true, jokes: true, restore: true } satisfies Record<RefreshKind, true>;

function isString(value: unknown): value is string { return typeof value === 'string'; }
function isNullableString(value: unknown) { return value === null || isString(value); }
function isStringArray(value: unknown) { return Array.isArray(value) && value.every(isString); }
function isSlug(value: unknown) { return isString(value) && isPublicSlug(value); }

function isState(value: unknown) {
  return record(value) && isIncarnation(value.incarnation) && uint(value.visibilityEpoch) &&
    uint(value.revision) && uint(value.lastReleaseSeq) && (value.lastReleaseAt === null || uint(value.lastReleaseAt));
}

function isCategory(value: unknown): value is Record<string, unknown> {
  return record(value) && isString(value.id) && isSlug(value.slug) && isString(value.label) && isNullableString(value.parentId);
}

function isRendition(value: unknown) {
  return record(value) && renditionRoles.some(role => role === value.role) && isString(value.url) &&
    uint(value.width, 1) && uint(value.height, 1) && isString(value.digest);
}

function isImage(value: unknown) {
  return record(value) && isString(value.id) && isString(value.alt) && isString(value.credit) && isString(value.sourcePageUrl) &&
    isNullableString(value.creator) && isNullableString(value.license) && isNullableString(value.licenseUrl) &&
    typeof value.illustration === 'boolean' && (value.illustrationCaption === undefined || value.illustrationCaption === illustrativeImageCaption) &&
    isString(value.digest) && isString(value.dHash) && isString(value.normalizedUrl) &&
    Array.isArray(value.renditions) && value.renditions.every(isRendition);
}

function isCard(value: unknown): value is Record<string, unknown> {
  return record(value) && isString(value.id) && isSlug(value.slug) && isString(value.categoryId) && uint(value.releaseSeq, 1) &&
    Number.isSafeInteger(value.releasedAt) && isString(value.headline) && isString(value.perex) && isImage(value.image);
}

function isTextVersion(value: unknown) {
  return record(value) && isString(value.language) && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(value.language) &&
    isString(value.headline) && isString(value.perex) && isStringArray(value.paragraphs) && isStringArray(value.captions);
}

function isPublisher(value: unknown) {
  return record(value) && isString(value.name) && isString(value.url) &&
    (value.publishedAt === null || Number.isSafeInteger(value.publishedAt)) && isNullableString(value.byline);
}

function isJokePlacement(value: unknown) {
  return record(value) && uint(value.afterStory, 1) && record(value.joke) && isString(value.joke.id) &&
    isString(value.joke.text) && isString(value.joke.label) && isString(value.joke.attributionUrl);
}

function isReadResult(request: ReadBrokerRequest, value: unknown) {
  switch (request.op) {
    case 'getState': return isState(value);
    case 'listCategories': return Array.isArray(value) && value.length <= 500 && value.every(isCategory);
    case 'getCategory': return value === null || (isCategory(value) && value.slug === request.slug);
    case 'getArticle': return value === null || (isCard(value) && value.slug === request.slug && isCategory(value.category) &&
      value.category.id === value.categoryId && isPublisher(value.publisher) && isTextVersion(value.czech) &&
      (value.original === null || isTextVersion(value.original)) && isNullableString(value.translationNotice) &&
      (value.editionScope === undefined || value.editionScope === 'full' || value.editionScope === 'shortened'));
    case 'readFeed': return record(value) && isState(value.state) && uint(value.snapshotRevision) && uint(value.storiesBefore) &&
      uint(value.head) && uint(value.featureHour) && uint(value.jokeBucket) && (value.jokeRevision === null || uint(value.jokeRevision, 1)) &&
      Array.isArray(value.featured) && value.featured.every(isCard) && Array.isArray(value.timeline) && value.timeline.every(isCard) &&
      Array.isArray(value.jokes) && value.jokes.every(isJokePlacement) && isNullableString(value.nextCursor);
    case 'getChange': return value === null || (record(value) && value.id === request.eventId && isIncarnation(value.incarnation) &&
      uint(value.revision) && isString(value.kind) && Object.hasOwn(changeKinds, value.kind) &&
      Array.isArray(value.slugs) && value.slugs.every(isSlug) && isStringArray(value.categoryIds));
  }
}

async function exchange<Request extends ReadBrokerRequest>(path: string, owner: ReturnType<typeof configuredSocketOwner>,
  request: Request): Promise<Result<Request['op']>> {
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
    validateBrokerSocket(path, owner);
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
      if (response.status === 200 && Object.keys(response).length === 2 && isReadResult(request, response.value) &&
        performance.now() < deadline) {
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
  const owner = configuredSocketOwner();
  validateSocketPath(path, owner);
  const request = <Request extends ReadBrokerRequest>(input: Request) => exchange(path, owner, input);
  return {
    getState: () => request({ op: 'getState' }),
    listCategories: () => request({ op: 'listCategories' }),
    getCategory: slug => request({ op: 'getCategory', slug }),
    getArticle: async (slug, expected) => {
      const { incarnation, visibilityEpoch } = expected ?? await request({ op: 'getState' });
      return request({ op: 'getArticle', slug, expectedVisibility: { incarnation, visibilityEpoch } });
    },
    readFeed: ({ scope, cursor, limit }: FeedInput = {}, now = Date.now()) =>
      request({ op: 'readFeed', now, scope, cursor, limit }),
    getChange: eventId => request({ op: 'getChange', eventId }),
    validateFeedCursor: (token: string, scope: CursorScope | undefined, now: number, state: DbState) =>
      validateFeedCursor(token, cursorKey, scope, now, state),
    close: () => {}, // Each operation closes its socket before resolving.
  };
}
