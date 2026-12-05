import { realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Row } from '../../lib/db/connection';
import { mapState } from '../../lib/db/store';

export class SqliteWalAnchorError extends Error {}

function existingDatabase(filename: string) {
  if (!isAbsolute(filename)) throw new SqliteWalAnchorError('SQLite WAL anchor requires a canonical path');
  const file = statSync(filename, { throwIfNoEntry: false });
  if (!file?.isFile() || file.nlink !== 1) {
    throw new SqliteWalAnchorError('SQLite WAL anchor requires an existing SQLite file with one link');
  }
  if (realpathSync(filename) !== filename) throw new SqliteWalAnchorError('SQLite WAL anchor requires a canonical path');
  return file;
}

export async function runSqliteWalAnchorCli(args: string[]) {
  const [fileFlag, filename] = args;
  if (args.length !== 2 || fileFlag !== '--file' || !filename) {
    throw new SqliteWalAnchorError('sqlite-wal-anchor requires --file FILE');
  }
  const original = existingDatabase(filename);
  const db = new DatabaseSync(filename, { readOnly: true, timeout: 0 });
  try {
    db.exec('PRAGMA query_only = ON');
    if (db.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'wal') {
      throw new SqliteWalAnchorError('SQLite WAL anchor requires WAL mode');
    }
    const state = db.prepare(`SELECT incarnation,revision,visibility_epoch,last_release_seq,last_release_at
      FROM public_state WHERE singleton=1`).get();
    if (!state) throw new SqliteWalAnchorError('SQLite WAL anchor requires committed public state');
    mapState(state as Row);

    const current = existingDatabase(filename);
    if (current.dev !== original.dev || current.ino !== original.ino) {
      throw new SqliteWalAnchorError('SQLite WAL anchor database changed during startup');
    }

    // Signal listeners alone do not keep Node alive. The idle timer performs no SQL.
    const hold = setInterval(() => {}, 2_147_483_647);
    const { promise: stopped, resolve: stop } = Promise.withResolvers<void>();
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    try {
      console.log('SQLite WAL anchor ready');
      await stopped;
    } finally {
      clearInterval(hold);
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  } finally { db.close(); }
}
