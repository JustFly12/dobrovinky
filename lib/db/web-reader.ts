import 'server-only';
import { createReadBrokerClient, type WebPublicationReader } from './read-broker-client';
import { readBrokerSocketEnv } from './read-broker-protocol';
import { createReader } from './reader';
import { webClock, webCursorKey } from '../web/config';

export function openWebReader(): WebPublicationReader {
  const primaryUrl = process.env.DOBROVINKY_READER_PRIMARY_URL;
  const token = process.env.DOBROVINKY_READER_TOKEN;
  const socketPath = process.env[readBrokerSocketEnv];
  const options = { cursorKey: webCursorKey(), clock: webClock };
  if (socketPath !== undefined) {
    if (primaryUrl !== undefined || token !== undefined || process.env.DOBROVINKY_LOCAL_DB !== undefined ||
      process.env.DOBROVINKY_LOCAL_FIXTURE_TIME !== undefined) throw new Error('Conflicting publication reader settings');
    return createReadBrokerClient(socketPath, options.cursorKey);
  }
  if (primaryUrl || token) {
    if (!primaryUrl || !token || process.env.DOBROVINKY_HOSTED_READER_VERIFIED !== '1') {
      throw new Error('Hosted reader requires a verified primary and read credential');
    }
    return createReader({ kind: 'hosted', primaryUrl, token }, options);
  }
  return createReader({ kind: 'local', filename: process.env.DOBROVINKY_LOCAL_DB || '.local/db/dobrovinky.sqlite' }, options);
}
