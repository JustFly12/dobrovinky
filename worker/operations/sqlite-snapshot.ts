import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdtempSync, openSync, readFileSync,
  readSync, realpathSync, rmSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import type { Row } from '../../lib/db/connection';
import { schemaVersion } from '../../lib/db/migrator';
import { mapState } from '../../lib/db/store';

export class SqliteSnapshotError extends Error {}

export function assertExclusiveAdmission(filename: string) {
  const lock = process.env.DOBROVINKY_MAINTENANCE_LOCK;
  if (process.platform === 'linux' && filename === process.env.DOBROVINKY_MAINTENANCE_DB && lock) {
    try {
      if (!isAbsolute(lock) || lock !== realpathSync(lock) || lock === filename) throw new Error();
      assertProtectedDirectories(dirname(lock), 0);
      const expected = lstatSync(lock, { bigint: true });
      const held = fstatSync(9, { bigint: true });
      const lockInfo = readFileSync('/proc/self/fdinfo/9', 'utf8');
      if (expected.isFile() && expected.uid === 0n && expected.gid === 0n &&
          (expected.mode & 0o7777n) === 0o444n && expected.nlink === 1n &&
          held.dev === expected.dev && held.ino === expected.ino &&
          /^lock:\s+\d+:\s+FLOCK\s+ADVISORY\s+WRITE\s+-?\d+\s+\S+\s+0\s+EOF$/m.test(lockInfo)) return;
    } catch {
      // A direct invocation has no maintenance descriptor.
    }
  }
  throw new SqliteSnapshotError('SQLite snapshot requires packaged exclusive maintenance admission');
}

export function sourceFile(filename: string) {
  const file = lstatSync(filename, { bigint: true, throwIfNoEntry: false });
  if (!file?.isFile() || file.nlink !== 1n || !isAbsolute(filename) || realpathSync(filename) !== filename) {
    throw new SqliteSnapshotError('SQLite snapshot requires an existing canonical source file with one link');
  }
  return file;
}

export function contains(directory: string, candidate: string) {
  const child = relative(directory, candidate);
  return child === '' || (child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child));
}

export const sqliteSidecars = ['-journal', '-shm', '-wal'];
export const backupGenerationMarker = 'component.json';
export const backupGenerationKind = 'dobrovinky-local-backup-component';

export function assertProtectedDirectories(directory: string, uid: number, allowStickyRoot = false) {
  for (let ancestor = directory; ; ancestor = dirname(ancestor)) {
    const info = lstatSync(ancestor);
    const protectedDirectory = (info.uid === 0 || info.uid === uid) && !(info.mode & 0o022);
    const stickySystemDirectory = allowStickyRoot && info.uid === 0 && Boolean(info.mode & 0o1000);
    if (!info.isDirectory() || (!protectedDirectory && !stickySystemDirectory)) {
      throw new SqliteSnapshotError('SQLite snapshot path has an unprotected ancestor');
    }
    if (ancestor === dirname(ancestor)) break;
  }
}

function recognizableBackupMarker(path: string) {
  try {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!fstatSync(fd).isFile()) return false;
      const buffer = Buffer.alloc(8193);
      const count = readSync(fd, buffer);
      return count < buffer.length && JSON.parse(buffer.toString('utf8', 0, count))?.kind === backupGenerationKind;
    } finally { closeSync(fd); }
  } catch {
    return false;
  }
}

export function assertOutsideBackupGeneration(directory: string) {
  for (let ancestor = directory; ; ancestor = dirname(ancestor)) {
    const marker = join(ancestor, backupGenerationMarker);
    const exists = (name: string) => lstatSync(join(ancestor, name), { throwIfNoEntry: false });
    const knownLayout = exists('media-manifest.json') && exists('cutoff') && exists('media');
    if (knownLayout || (exists(backupGenerationMarker) && recognizableBackupMarker(marker))) {
      throw new SqliteSnapshotError('Backup destination is inside a finalized generation');
    }
    if (ancestor === dirname(ancestor)) break;
  }
}

export function availableDestination(filename: string, output: string) {
  const directory = dirname(output);
  const uid = process.geteuid?.();
  const destination = lstatSync(directory, { throwIfNoEntry: false });
  if (!isAbsolute(output) || resolve(output) !== output || !destination?.isDirectory() ||
      destination.uid !== uid || (destination.mode & 0o7777) !== 0o700 ||
      realpathSync(directory) !== directory || contains(dirname(filename), directory) || contains(directory, filename)) {
    throw new SqliteSnapshotError('SQLite snapshot requires a separate canonical output directory owned by the operator with mode 0700');
  }
  assertProtectedDirectories(dirname(directory), uid, true);
  assertOutsideBackupGeneration(directory);
  for (const suffix of ['', ...sqliteSidecars]) {
    if (lstatSync(output + suffix, { throwIfNoEntry: false })) {
      throw new SqliteSnapshotError('SQLite snapshot output or a SQLite sidecar already exists');
    }
  }
}

function openReadOnly(filename: string) {
  return new DatabaseSync(filename, { readOnly: true, timeout: 0 });
}

function databaseInventory(db: DatabaseSync) {
  if (db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()) {
    throw new SqliteSnapshotError('SQLite snapshot integrity or foreign-key verification failed');
  }

  const site = db.prepare('SELECT * FROM site_state').all();
  const published = db.prepare('SELECT * FROM public_state').all();
  if (site.length !== 1 || published.length !== 1 || site[0].singleton !== 1 || published[0].singleton !== 1) {
    throw new SqliteSnapshotError('SQLite snapshot state verification failed');
  }
  const state = mapState(site[0] as Row);
  if (!/^[0-9a-f]{32}$/.test(state.incarnation) || !isDeepStrictEqual(state, mapState(published[0] as Row))) {
    throw new SqliteSnapshotError('SQLite snapshot state verification failed');
  }

  const migrations = db.prepare('SELECT * FROM schema_migration ORDER BY version').all();
  if (migrations.length < 2 || migrations.length > schemaVersion ||
      migrations.some((row, i) => row.version !== i + 1)) {
    throw new SqliteSnapshotError('SQLite snapshot schema verification failed');
  }
  const schema = db.prepare('SELECT type, name, tbl_name, sql FROM main.sqlite_schema ORDER BY type, name').all();
  const userVersion = db.prepare('PRAGMA user_version').get();
  const counts = schema.filter(row => row.type === 'table').map(({ name }) => {
    const identifier = '"' + String(name).replaceAll('"', '""') + '"';
    const count = db.prepare('SELECT count(*) AS total FROM main.' + identifier);
    count.setReadBigInts(true);
    return count.get()?.total;
  });
  return { site, published, migrations, schema, userVersion, counts };
}

export function syncPath(path: string) {
  const fd = openSync(path, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

async function writeVerifiedCopy(source: DatabaseSync, expected: ReturnType<typeof databaseInventory>, staged: string) {
  closeSync(openSync(staged, 'wx', 0o600));
  await backup(source, staged);

  // Make the copy self-contained without changing the source journal mode.
  const copy = new DatabaseSync(staged, { timeout: 0 });
  try {
    if (copy.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode !== 'delete') {
      throw new SqliteSnapshotError('SQLite snapshot could not finalize its journal mode');
    }
  } finally { copy.close(); }

  const verification = openReadOnly(staged);
  try {
    verification.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
    if (!isDeepStrictEqual(expected, databaseInventory(verification))) {
      throw new SqliteSnapshotError('SQLite snapshot differs from the authoritative source');
    }
  } finally { verification.close(); }
  if (sqliteSidecars.some(suffix => lstatSync(staged + suffix, { throwIfNoEntry: false }))) {
    throw new SqliteSnapshotError('SQLite snapshot has unfinished SQLite sidecars');
  }

  syncPath(staged);
}

type VerifiedSnapshot = {
  schemaVersion: number;
  tableCount: number;
  state: ReturnType<typeof mapState>;
  verifySource: () => void;
};

export async function withSqliteSnapshot<T>(
  filename: string,
  original: ReturnType<typeof sourceFile>,
  capture: (copy: (staged: string) => Promise<VerifiedSnapshot>) => Promise<T>,
) {
  const source = openReadOnly(filename);
  try {
    source.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
    const dataVersion = source.prepare('PRAGMA data_version');
    const originalVersion = dataVersion.get();
    const expected = databaseInventory(source);

    function verifySource() {
      const current = sourceFile(filename);
      if (current.dev !== original.dev || current.ino !== original.ino ||
          !isDeepStrictEqual(originalVersion, dataVersion.get())) {
        throw new SqliteSnapshotError('SQLite snapshot source changed during verification');
      }
    }

    return await capture(async staged => {
      await writeVerifiedCopy(source, expected, staged);
      source.exec('COMMIT');
      verifySource();
      return {
        schemaVersion: expected.migrations.length, tableCount: expected.counts.length,
        state: mapState(expected.site[0] as Row), verifySource,
      };
    });
  } finally { source.close(); }
}

export async function runSqliteSnapshotCli(args: string[]) {
  const [fileFlag, filename, outputFlag, output] = args;
  if (args.length !== 4 || fileFlag !== '--file' || !filename || outputFlag !== '--output' || !output) {
    throw new SqliteSnapshotError('sqlite-snapshot requires --file FILE --output FILE');
  }
  assertExclusiveAdmission(filename);
  const original = sourceFile(filename);
  availableDestination(filename, output);

  return withSqliteSnapshot(filename, original, async copy => {
    const directory = dirname(output);
    const staging = mkdtempSync(join(directory, '.sqlite-snapshot-'));
    const staged = join(staging, 'snapshot.sqlite');
    try {
      const { schemaVersion, tableCount } = await copy(staged);
      availableDestination(filename, output);
      // The hard link installs one verified file atomically and fails if the name exists.
      linkSync(staged, output);
      syncPath(directory);
      return { schemaVersion, tableCount };
    } finally { rmSync(staging, { recursive: true, force: true }); }
  });
}
