import { resolve } from 'node:path';
import { validateMediaDeliveryBase } from '../db/publication';
import { readBrokerSocketEnv } from '../db/read-broker-protocol';
import { decodeRefreshSecret } from '../feed/refresh';
import { readerPath } from './paths';

export function webClock() {
  const fixed = process.env.DOBROVINKY_LOCAL_FIXTURE_TIME;
  if (!fixed) return Date.now();
  if (!process.env.DOBROVINKY_LOCAL_DB || process.env.DOBROVINKY_READER_PRIMARY_URL || process.env.DOBROVINKY_READER_TOKEN) {
    throw new Error('A fixed fixture clock requires an explicit local database');
  }
  const time = Number(fixed);
  if (!/^\d+$/.test(fixed) || !Number.isSafeInteger(time) || time <= 0) throw new Error('Invalid fixture clock');
  return time;
}

export function webCursorKey() {
  return decodeRefreshSecret(process.env.DOBROVINKY_CURSOR_SECRET);
}

export function webRefreshKey() {
  const setting = process.env.DOBROVINKY_REFRESH_SECRET;
  const refreshKey = setting ? decodeRefreshSecret(setting) : undefined;
  if (refreshKey && Buffer.from(webCursorKey()).equals(refreshKey)) throw new Error('Reader keys must be independent');
  return refreshKey;
}

export function localMedia() {
  if (process.env[readBrokerSocketEnv] !== undefined || process.env.DOBROVINKY_READ_BROKER_MEDIA_BASE !== undefined) return null;
  const directory = process.env.DOBROVINKY_LOCAL_MEDIA_DIR;
  const origin = process.env.DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN;
  if (!directory || !origin || !process.env.DOBROVINKY_LOCAL_DB ||
    process.env.DOBROVINKY_READER_PRIMARY_URL || process.env.DOBROVINKY_READER_TOKEN) return null;
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || !url.hostname.endsWith('.example.org')) throw new Error('Invalid local media manifest origin');
  return { directory: resolve(directory), origin };
}

export function brokerMedia() {
  const socketPath = process.env[readBrokerSocketEnv];
  const base = process.env.DOBROVINKY_READ_BROKER_MEDIA_BASE;
  if (base === undefined) return null;
  if (!socketPath || [
    process.env.DOBROVINKY_LOCAL_MEDIA_DIR, process.env.DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN,
    process.env.DOBROVINKY_LOCAL_DB, process.env.DOBROVINKY_LOCAL_FIXTURE_TIME,
    process.env.DOBROVINKY_READER_PRIMARY_URL, process.env.DOBROVINKY_READER_TOKEN,
  ].some(value => value !== undefined) || new URL(validateMediaDeliveryBase(base)).pathname !== readerPath('/media')) {
    throw new Error('Invalid publication media configuration');
  }
  return { socketPath, base };
}
