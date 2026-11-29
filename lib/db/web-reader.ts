import 'server-only';
import { createReader } from './reader';
import { webClock, webCursorKey } from '../web/config';

export function openWebReader() {
  const primaryUrl = process.env.DOBROVINKY_READER_PRIMARY_URL;
  const token = process.env.DOBROVINKY_READER_TOKEN;
  const options = { cursorKey: webCursorKey(), clock: webClock };
  if (primaryUrl || token) {
    if (!primaryUrl || !token || process.env.DOBROVINKY_HOSTED_READER_VERIFIED !== '1') {
      throw new Error('Hosted reader requires a verified primary and read credential');
    }
    return createReader({ kind: 'hosted', primaryUrl, token }, options);
  }
  return createReader({ kind: 'local', filename: process.env.DOBROVINKY_LOCAL_DB || '.local/db/dobrovinky.sqlite' }, options);
}
