import { createHash } from 'node:crypto';
import {
  type BigIntStats, closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readSync, realpathSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { readJournalCutoff } from '../../lib/db/attempt-journal';
import {
  assertExclusiveAdmission, assertProtectedDirectories, availableDestination, contains, sourceFile,
  sqliteSidecars, SqliteSnapshotError, syncPath, withSqliteSnapshot,
} from './sqlite-snapshot';

const statOptions = { bigint: true, throwIfNoEntry: false } as const;
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

function unchanged(expected: BigIntStats, current: BigIntStats | undefined) {
  return current?.dev === expected.dev && current.ino === expected.ino &&
    current.size === expected.size && current.ctimeNs === expected.ctimeNs &&
    current.mtimeNs === expected.mtimeNs && current.uid === expected.uid &&
    current.mode === expected.mode && current.nlink === expected.nlink;
}

function openJournal(path: string, kind: 'attempts' | 'withdrawals') {
  const parent = dirname(path);
  const uid = process.geteuid!();
  if (!isAbsolute(path) || resolve(path) !== path || realpathSync(parent) !== parent) {
    throw new SqliteSnapshotError('Backup cutoff requires canonical journal paths');
  }
  assertProtectedDirectories(parent, uid, true);
  const dir = openSync(parent, readFlags | constants.O_DIRECTORY);
  let fd: number | undefined;
  try {
    const directory = fstatSync(dir, { bigint: true });
    // The withdrawal journal shares the broker-readable database directory.
    // Only that directory may grant read/search access to its group.
    const disallowed = kind === 'withdrawals' ? 0o7027n : 0o7077n;
    if (directory.uid !== BigInt(uid) || (directory.mode & disallowed) !== 0n) {
      throw new SqliteSnapshotError('Backup cutoff requires an owner-controlled journal directory');
    }

    // Resolve the basename against the opened directory, including an authoritative
    // ENOENT. A missing or replaced directory can never be reported as absence.
    const anchored = join('/proc/self/fd', String(dir), basename(path));
    const initial = lstatSync(anchored, statOptions);
    if (initial) {
      if (!initial.isFile() || initial.nlink !== 1n || initial.uid !== BigInt(uid) ||
          (initial.mode & 0o7077n) !== 0n) {
        throw new SqliteSnapshotError('Backup cutoff requires an owner-only journal with one link');
      }
      fd = openSync(anchored, readFlags);
    }

    function verify() {
      if (realpathSync(parent) !== parent || !unchanged(directory, lstatSync(parent, statOptions))) {
        throw new SqliteSnapshotError('Backup cutoff journal directory changed');
      }
      const current = lstatSync(anchored, statOptions);
      if (initial && fd !== undefined) {
        if (unchanged(initial, current) && unchanged(initial, fstatSync(fd, { bigint: true }))) return;
      } else if (!current) {
        return;
      }
      throw new SqliteSnapshotError('Backup cutoff journal changed');
    }

    verify();
    return {
      verify,
      copy(output: string) {
        verify();
        if (fd !== undefined) fsyncSync(fd);
        fsyncSync(dir);
        if (fd === undefined) return { status: 'absent' as const };

        const { data, completeFrames, tail } = readJournalCutoff(fd, kind);
        const file = kind + '.jsonl';
        const copy = writePrivateFile(join(output, file), data);
        verify();
        return { status: 'present' as const, file, ...copy, completeFrames, tail };
      },
      close() {
        try {
          if (fd !== undefined) closeSync(fd);
        } finally { closeSync(dir); }
      },
    };
  } catch (error) {
    try {
      if (fd !== undefined) closeSync(fd);
    } finally { closeSync(dir); }
    throw error;
  }
}

export function describePrivateFile(fd: number, sync: boolean, maxBytes = Number.MAX_SAFE_INTEGER) {
  const reference = fstatSync(fd, { bigint: true });
  if (!reference.isFile() || reference.nlink !== 1n || reference.uid !== BigInt(process.geteuid!()) ||
      (reference.mode & 0o7777n) !== 0o600n || reference.size > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new SqliteSnapshotError('Backup cutoff requires a private output file with one link');
  }
  if (reference.size > BigInt(maxBytes)) throw new SqliteSnapshotError('Backup generation file exceeds its size bound');

  if (sync) fsyncSync(fd);
  const hash = createHash('sha256');
  const buffer = Buffer.alloc(64 * 1024);
  const bytes = Number(reference.size);
  for (let offset = 0; offset < bytes;) {
    const read = readSync(fd, buffer, 0, Math.min(buffer.length, bytes - offset), offset);
    if (!read) throw new SqliteSnapshotError('Backup cutoff output changed during verification');
    hash.update(buffer.subarray(0, read));
    offset += read;
  }
  if (!unchanged(reference, fstatSync(fd, { bigint: true }))) {
    throw new SqliteSnapshotError('Backup cutoff output changed during verification');
  }
  return { bytes, sha256: hash.digest('hex') };
}

export function writePrivateFile(path: string, data: Buffer) {
  const fd = openSync(path, 'wx+', 0o600);
  try {
    writeFileSync(fd, data);
    const copy = describePrivateFile(fd, true);
    if (copy.bytes !== data.length || copy.sha256 !== createHash('sha256').update(data).digest('hex')) {
      throw new SqliteSnapshotError('Backup cutoff output differs from verified input');
    }
    return copy;
  } finally { closeSync(fd); }
}

type CapturedCutoff = { receiptSha256: string; verifySources: () => void };

async function capture<T>(
  filename: string, output: string, attemptsPath: string, withdrawalPath: string,
  after: (cutoff: CapturedCutoff) => T | Promise<T>,
) {
  const original = sourceFile(filename);
  availableDestination(filename, output);
  return withSqliteSnapshot(filename, original, async copy => {
    // A cold SQLite read can create WAL sidecars in the withdrawal directory.
    // Open the journals after SQLite establishes its transaction and still
    // before copying any bytes, all under the same exclusive maintenance lock.
    const attempts = openJournal(attemptsPath, 'attempts');
    try {
      const withdrawals = openJournal(withdrawalPath, 'withdrawals');
      try {
        // Exclusive directory creation reserves this output name, including after a crash.
        mkdirSync(output, { mode: 0o700 });
        const parent = dirname(output);
        let published = false;
        try {
          const file = 'snapshot.sqlite';
          const snapshot = join(output, file);
          const { verifySource, ...meta } = await copy(snapshot);
          const snapshotFd = openSync(snapshot, readFlags);
          let description;
          try { description = describePrivateFile(snapshotFd, true); } finally { closeSync(snapshotFd); }
          const receipt = {
            version: 1,
            kind: 'dobrovinky-sqlite-journal-cutoff',
            database: { file, ...meta, ...description },
            attempts: attempts.copy(output),
            withdrawals: withdrawals.copy(output),
          };

          function verifySources() {
            verifySource();
            attempts.verify();
            withdrawals.verify();
            assertExclusiveAdmission(filename);
          }

          const staging = mkdtempSync(join(parent, '.backup-cutoff-'));
          let receiptSha256: string;
          try {
            const stagedReceipt = join(staging, 'receipt.tmp');
            const receiptData = Buffer.from(JSON.stringify(receipt) + '\n');
            ({ sha256: receiptSha256 } = writePrivateFile(stagedReceipt, receiptData));
            syncPath(output);
            syncPath(parent);
            verifySources();
            linkSync(stagedReceipt, join(output, 'receipt.json'));
            unlinkSync(stagedReceipt);
            syncPath(output);
            published = true;
          } finally { rmSync(staging, { recursive: true, force: true }); }
          return await after({ receiptSha256, verifySources });
        } finally {
          if (!published) rmSync(output, { recursive: true, force: true });
        }
      } finally { withdrawals.close(); }
    } finally { attempts.close(); }
  });
}

export async function withBackupCutoff<T>(filename: string, output: string, after: (cutoff: CapturedCutoff) => T | Promise<T>) {
  assertExclusiveAdmission(filename);

  const attemptsPath = process.env.DOBROVINKY_JOURNAL_PATH;
  const withdrawalPath = filename + '.withdrawals.jsonl';
  if (!attemptsPath || !attemptsPath.trim() ||
      [filename, withdrawalPath, process.env.DOBROVINKY_MAINTENANCE_LOCK,
        ...sqliteSidecars.map(suffix => filename + suffix)].includes(attemptsPath) ||
      contains(dirname(attemptsPath), dirname(output)) || contains(dirname(output), attemptsPath)) {
    throw new SqliteSnapshotError('Backup cutoff requires the distinct configured model/object journal and a separate output tree');
  }
  try {
    return await capture(filename, output, attemptsPath, withdrawalPath, after);
  } catch (error) {
    if (error instanceof SqliteSnapshotError) throw error;
    throw new SqliteSnapshotError('Backup cutoff failed. Verify the private journal paths, frames and output.');
  }
}

export async function runBackupCutoffCli(args: string[]) {
  const [fileFlag, filename, outputFlag, output] = args;
  if (args.length !== 4 || fileFlag !== '--file' || !filename || outputFlag !== '--output' || !output) {
    throw new SqliteSnapshotError('backup-cutoff requires --file FILE --output DIRECTORY');
  }
  return withBackupCutoff(filename, output, ({ receiptSha256 }) => ({ receiptSha256 }));
}
