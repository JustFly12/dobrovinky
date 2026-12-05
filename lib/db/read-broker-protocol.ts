import { lstatSync } from 'node:fs';
import type { Socket } from 'node:net';
import { dirname, isAbsolute, normalize } from 'node:path';
import { isPublicSlug } from '../web/http';
import type { FeedInput } from '../feed/assemble';
import { cursorLifetimeMs } from '../feed/cursor';
import { DbError } from './store';
import { renditionByteCaps, renditionRoles, type DbState, type RenditionRole } from './types';

export const readBrokerSocketEnv = 'DOBROVINKY_READ_BROKER_SOCKET';
export const requestBytes = 8192;
export const responseBytes = 8 * 1024 * 1024;
export const brokerConnectionLimit = 16;
export const brokerDeadlineMs = 1500;
export const clientDeadlineMs = 2000;
export const socketMode = 0o660;
export const initialSocketMode = 0o600;

type Visibility = Pick<DbState, 'incarnation' | 'visibilityEpoch'>;
export type ReadBrokerMediaRequest = { op: 'getMedia'; method: 'GET' | 'HEAD'; digest: string; role: RenditionRole };
export type ReadBrokerMediaValue = { bytes: number; body?: string } | null;
export type ReadBrokerRequest =
  | { op: 'getState' }
  | { op: 'listCategories' }
  | { op: 'getCategory'; slug: string }
  | { op: 'getArticle'; slug: string; expectedVisibility: Visibility }
  | { op: 'readFeed'; now: number; scope?: FeedInput['scope']; cursor?: string; limit?: number }
  | { op: 'getChange'; eventId: string }
  | ReadBrokerMediaRequest;

export function brokerResponseLimit(request: ReadBrokerRequest) {
  if (request.op !== 'getMedia') return responseBytes;
  return 256 + (request.method === 'GET' ? 4 * Math.ceil(renditionByteCaps[request.role] / 3) : 0);
}

export function brokerUnavailable() { return new DbError('Publication reader unavailable', 503); }

type SocketOwner = { uid: number; gid: number };

export function effectiveSocketOwner(): SocketOwner {
  const uid = process.geteuid?.();
  const gid = process.getegid?.();
  if (uid === undefined || gid === undefined) throw brokerUnavailable();
  return { uid, gid };
}

export function configuredSocketOwner(): SocketOwner {
  const { DOBROVINKY_READ_BROKER_UID: uid, DOBROVINKY_READ_BROKER_GID: gid } = process.env;
  if (uid === undefined && gid === undefined) return effectiveSocketOwner();
  if (!validOwnerId(uid) || !validOwnerId(gid)) throw brokerUnavailable();
  return { uid: Number(uid), gid: Number(gid) };
}

export function validOwnerId(value: string | undefined) {
  return value !== undefined && /^(0|[1-9][0-9]{0,9})$/.test(value) && Number(value) < 0xffffffff;
}

export function validateSocketPath(path: string, owner: SocketOwner) {
  // Use the smallest supported pathname capacity, with space for the NUL terminator.
  if (!isAbsolute(path) || normalize(path) !== path || path.startsWith('//') || path.endsWith('/') ||
    dirname(path) === '/' || Buffer.byteLength(path) > 100 || /[\u0000-\u001f\u007f]/.test(path)) throw brokerUnavailable();
  const parent = lstatSync(dirname(path), { throwIfNoEntry: false });
  // Keep the address inside a private directory. The web group needs traversal only.
  if (!parent?.isDirectory() || parent.uid !== owner.uid || parent.gid !== owner.gid ||
    ![0o700, 0o710].includes(parent.mode & 0o7777)) throw brokerUnavailable();
}

export function validateBrokerSocket(path: string, owner: SocketOwner, mode = socketMode) {
  validateSocketPath(path, owner);
  const node = lstatSync(path, { throwIfNoEntry: false });
  if (!node?.isSocket() || node.uid !== owner.uid || node.gid !== owner.gid ||
    (node.mode & 0o7777) !== mode) throw brokerUnavailable();
}

export async function readSocketBody(socket: Socket, maxBytes: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  // Reading the peer's half-close must leave our write side available for the reply.
  for await (const chunk of socket.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (length > maxBytes) { socket.destroy(); throw brokerUnavailable(); }
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length)));
}

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function fields(value: Record<string, unknown>, ...keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key));
}

export function uint(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function isIncarnation(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}

function slug(value: unknown): value is string {
  return typeof value === 'string' && isPublicSlug(value);
}

function scope(value: unknown) {
  return record(value) && fields(value, 'categoryId', 'categorySlug') &&
    typeof value.categoryId === 'string' && !!value.categoryId.trim() && value.categoryId.length <= 256 &&
    !value.categoryId.includes('\0') && (value.categorySlug === undefined || slug(value.categorySlug));
}

function visibility(value: unknown) {
  return record(value) && fields(value, 'incarnation', 'visibilityEpoch') &&
    isIncarnation(value.incarnation) && uint(value.visibilityEpoch);
}

export function isReadBrokerMediaRequest(value: unknown): value is ReadBrokerMediaRequest {
  return record(value) && value.op === 'getMedia' && fields(value, 'op', 'method', 'digest', 'role') &&
    (value.method === 'GET' || value.method === 'HEAD') && typeof value.digest === 'string' &&
    value.digest.length === 64 && /^[0-9a-f]{64}$/.test(value.digest) && renditionRoles.some(role => role === value.role);
}

export function isReadBrokerMediaValue(request: ReadBrokerMediaRequest, value: unknown): value is ReadBrokerMediaValue {
  if (value === null) return true;
  if (!record(value) || !uint(value.bytes, 20, renditionByteCaps[request.role])) return false;
  if (request.method === 'HEAD') return fields(value, 'bytes');
  if (!fields(value, 'bytes', 'body') || typeof value.body !== 'string' ||
    value.body.length !== 4 * Math.ceil(value.bytes / 3)) return false;
  const body = Buffer.from(value.body, 'base64');
  return body.length === value.bytes && body.toString('base64') === value.body;
}

export function isReadBrokerRequest(value: unknown, now: number): value is ReadBrokerRequest {
  if (!record(value)) return false;
  switch (value.op) {
    case 'getState':
    case 'listCategories': return fields(value, 'op');
    case 'getCategory': return fields(value, 'op', 'slug') && slug(value.slug);
    case 'getArticle': return fields(value, 'op', 'slug', 'expectedVisibility') && slug(value.slug) && visibility(value.expectedVisibility);
    case 'getChange': return fields(value, 'op', 'eventId') && typeof value.eventId === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.eventId);
    case 'readFeed': return fields(value, 'op', 'scope', 'cursor', 'limit', 'now') &&
      uint(value.now, 0, Number.MAX_SAFE_INTEGER - cursorLifetimeMs) && Math.abs(now - value.now) <= clientDeadlineMs &&
      (value.scope === undefined || scope(value.scope)) && (value.limit === undefined || uint(value.limit, 1, 100)) &&
      (value.cursor === undefined || (typeof value.cursor === 'string' && value.cursor.length <= 4096));
    case 'getMedia': return isReadBrokerMediaRequest(value);
    default: return false;
  }
}
