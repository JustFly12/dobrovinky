import {
  closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { objectReservationBinding } from '../../lib/db/accounting';
import { readJournalCutoff } from '../../lib/db/attempt-journal';
import { nonempty } from '../../lib/db/store';
import { renditionByteCaps } from '../../lib/db/types';
import { imageDigest, mediaPhysicalKey } from '../../lib/images/storage';
import { createLocalMediaStore } from '../images/local-store';
import { describeFsyncedFile, withBackupCutoff, writePrivateFile } from './backup-cutoff';
import {
  assertExclusiveAdmission, assertOutsideBackupGeneration, assertProtectedDirectories, availableDestination,
  backupGenerationKind, backupGenerationMarker, contains, sourceFile, SqliteSnapshotError, syncPath,
} from './sqlite-snapshot';

const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const privateStat = { throwIfNoEntry: false } as const;
const objectKinds = new Set(['put', 'copy', 'delete', 'get', 'head', 'list']);

function requireBackup(condition: unknown, message: string): asserts condition {
  if (!condition) throw new SqliteSnapshotError(message);
}

function json(data: unknown) {
  return Buffer.from(JSON.stringify(data) + '\n');
}

function requirePrivateDirectory(path: string) {
  const stat = lstatSync(path, privateStat);
  requireBackup(stat?.isDirectory() && stat.uid === process.geteuid!() &&
    (stat.mode & 0o7777) === 0o700 && realpathSync(path) === path, 'Backup generation directory must be private');
}

function requireEntries(directory: string, names: string[]) {
  const expected = new Set(names);
  const actual = readdirSync(directory);
  requireBackup(actual.length === expected.size && actual.every(name => expected.has(name)),
    'Backup generation directory entries differ from the bound files');
}

type FileDigest = { bytes: number; sha256: string };
type JournalReceipt = { status: 'absent' } | ({
  status: 'present'; file: string; completeFrames: number; tail: ReturnType<typeof readJournalCutoff>['tail'];
} & FileDigest);
type CutoffReceipt = {
  kind: string; version: number;
  database: FileDigest & { file: string; state: { revision: number } };
  attempts: JournalReceipt; withdrawals: JournalReceipt;
};

function withPrivateFile<T>(path: string, read: (fd: number, meta: FileDigest) => T) {
  const fd = openSync(path, readFlags);
  try { return read(fd, describeFsyncedFile(fd)); } finally { closeSync(fd); }
}

function readSmallJson(path: string) {
  return withPrivateFile(path, (fd, meta) => {
    requireBackup(meta.bytes <= 8192, 'Backup generation receipt exceeds its size bound');
    const data = readFileSync(fd);
    requireBackup(meta.sha256 === imageDigest(data), 'Backup generation receipt changed while reading');
    return { data, hash: meta.sha256, parsed: JSON.parse(data.toString('utf8')) };
  });
}

function requireFile(recorded: FileDigest, actual: FileDigest) {
  requireBackup(recorded.bytes === actual.bytes && recorded.sha256 === actual.sha256,
    'Backup generation file differs from its verified bytes');
}

type ObjectRef = {
  key: string; kind: 'rendition' | 'grant'; role: keyof typeof renditionByteCaps;
  digest: string; bytes: number; stored_digest: string | null; stored_bytes: number | null;
  state: 'staged' | 'ready' | 'deleting' | 'deleted' | null;
};
type MediaObject = Pick<ObjectRef, 'key' | 'digest' | 'bytes'>;

function mediaInventory(db: DatabaseSync, bucket: string) {
  const objects = new Map<string, MediaObject>();
  const unresolvedReferences = [];
  let total = 0;
  const refs = db.prepare(`
    WITH refs AS (
      SELECT object_key AS key, 'rendition' AS kind, role, digest, bytes FROM rendition
      UNION
      SELECT object_key, 'grant', role, digest, bytes FROM public_media_grant
    )
    SELECT refs.*, o.state, o.digest AS stored_digest, o.bytes AS stored_bytes
    FROM refs LEFT JOIN stored_object o ON o.key=refs.key
    ORDER BY refs.key, refs.kind, refs.role, refs.digest, refs.bytes`).iterate();
  for (const ref of refs as Iterable<ObjectRef>) {
    const { key, kind, role, digest, bytes, state } = ref;
    if (state !== 'ready') {
      unresolvedReferences.push({ key, kind, role, digest, bytes, state: state ?? 'missing' });
      continue;
    }
    requireBackup(key === mediaPhysicalKey(bucket, digest) && digest === ref.stored_digest &&
      bytes === ref.stored_bytes && bytes >= 1 && bytes <= renditionByteCaps[role],
    'Required ready media has inconsistent key, digest or size metadata');
    if (!objects.has(key)) {
      total += bytes;
      requireBackup(total <= 8_000_000_000, 'Required media exceeds the physical storage budget');
      objects.set(key, { key, digest, bytes });
    }
  }
  return { objects: [...objects.values()], unresolvedReferences };
}

function inspectCutoff(output: string, cutoffReceiptSha256: string, generationId: string, bucket: string) {
  mediaPhysicalKey(bucket, '0'.repeat(64));
  const directory = join(output, 'cutoff');
  requirePrivateDirectory(directory);
  const { parsed, hash } = readSmallJson(join(directory, 'receipt.json'));
  const receipt = parsed as CutoffReceipt;
  requireBackup(hash === cutoffReceiptSha256 && receipt.kind === 'dobrovinky-sqlite-journal-cutoff' &&
    receipt.version === 1 && receipt.database.file === 'snapshot.sqlite' &&
    Number.isSafeInteger(receipt.database.state.revision), 'Backup generation cutoff receipt differs');
  const journals = ['attempts', 'withdrawals'] as const;
  const journalFiles = [];
  for (const kind of journals) {
    const expected = receipt[kind];
    if (expected.status === 'absent') continue;
    requireBackup(expected.status === 'present' && expected.file === kind + '.jsonl',
      'Backup generation journal receipt differs');
    journalFiles.push(expected.file);
  }
  requireEntries(directory, ['receipt.json', receipt.database.file, ...journalFiles]);

  const snapshot = join(directory, 'snapshot.sqlite');
  withPrivateFile(snapshot, (_fd, meta) => requireFile(receipt.database, meta));

  const db = new DatabaseSync(snapshot, { readOnly: true, timeout: 0 });
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
    const revision = receipt.database.state.revision;
    requireBackup(db.prepare('SELECT revision FROM site_state WHERE singleton=1').get()?.revision === revision,
      'Backup generation revision differs from the SQLite copy');
    const pendingOperations = db.prepare(`SELECT op.id, op.period, op.kind, op.key, op.digest, op.bytes, op.status, op.created_at
      FROM object_operation op WHERE
        (op.status IN ('reserved','unknown') AND op.kind IN ('put','copy','delete'))
        OR (op.status='failed' AND op.kind='delete' AND EXISTS (
          SELECT 1 FROM stored_object o WHERE o.key=op.key AND o.state='deleting'
        ))
      ORDER BY op.id`).all();
    const recorded = db.prepare(`SELECT period,kind,class,key,digest,bytes,recovery,payload_digest,created_at
      FROM object_operation WHERE id=?`);
    const unmatchedJournalObjects = new Map<string, object>();
    const journalTails: ('attempts' | 'withdrawals')[] = [];
    for (const kind of journals) {
      const expected = receipt[kind];
      if (expected.status === 'absent') continue;
      withPrivateFile(join(directory, expected.file), (fd, meta) => {
        requireFile(expected, meta);
        const verified = readJournalCutoff(fd, kind, entry => {
          if (entry.kind !== 'object') return;
          const operation = entry.attempt;
          const { kind, period } = operation;
          requireBackup(objectKinds.has(kind) && typeof operation.key === 'string' &&
            (entry.recovery === undefined || typeof entry.recovery === 'boolean'), 'Invalid object journal operation');
          nonempty(period, 'quota period');
          if (kind === 'put' || kind === 'copy') {
            requireBackup(typeof operation.digest === 'string' &&
              (operation.prospectiveLive === undefined || Array.isArray(operation.prospectiveLive)),
            'Invalid object journal write');
          } else {
            requireBackup(!('digest' in operation || 'bytes' in operation || 'prospectiveLive' in operation),
              'Invalid object journal operation fields');
          }
          const recovery = entry.recovery ?? false;
          const { id, key, cls, fingerprint, bytes, hash } = objectReservationBinding(operation, recovery);
          const intent = { period, kind, key, digest: fingerprint, bytes };
          const binding = {
            ...intent, class: cls, recovery: Number(recovery), payload_digest: hash, created_at: entry.at,
          };
          const row = recorded.get(id);
          if (!row || !isDeepStrictEqual({ ...row }, binding)) {
            const evidence = { id, ...intent, at: entry.at, reason: row ? 'conflicting-row' : 'missing-row' };
            unmatchedJournalObjects.set(JSON.stringify(evidence), evidence);
          }
        });
        requireBackup(verified.data.length === meta.bytes && imageDigest(verified.data) === meta.sha256 &&
          verified.completeFrames === expected.completeFrames && isDeepStrictEqual(verified.tail, expected.tail),
        'Backup generation journal bytes or boundaries differ');
        if (verified.tail) journalTails.push(kind);
      });
    }
    const inventory = mediaInventory(db, bucket);
    return {
      version: 1, generationId, revision, bucket, cutoffReceiptSha256,
      databaseSha256: receipt.database.sha256, ...inventory,
      pendingOperations, unmatchedJournalObjects: [...unmatchedJournalObjects.values()], journalTails,
    };
  } finally { db.close(); }
}

type Manifest = ReturnType<typeof inspectCutoff>;

function requireMediaEntries(output: string, manifest: Manifest) {
  const media = join(output, 'media');
  requirePrivateDirectory(media);
  requireEntries(media, [manifest.bucket]);
  const bucket = join(media, manifest.bucket);
  requirePrivateDirectory(bucket);
  requireEntries(bucket, manifest.objects.map(item => basename(item.key)));
}

function markerFor(manifest: Manifest) {
  const needsReconciliation = manifest.unresolvedReferences.length || manifest.pendingOperations.length ||
    manifest.unmatchedJournalObjects.length || manifest.journalTails.length;
  return {
    version: 1, kind: backupGenerationKind,
    status: needsReconciliation ? 'needs-reconciliation' as const : 'verified-local' as const,
    generationId: manifest.generationId, bucket: manifest.bucket,
    cutoffReceiptSha256: manifest.cutoffReceiptSha256, manifestSha256: imageDigest(json(manifest)),
  };
}

function mediaSource(output: string) {
  const root = process.env.DOBROVINKY_MEDIA_DIRECTORY;
  const bucket = process.env.DOBROVINKY_MEDIA_BUCKET;
  const groupSetting = process.env.DOBROVINKY_MEDIA_GROUP_GID;
  const group = groupSetting === undefined ? undefined : Number(groupSetting);
  requireBackup(root && bucket && isAbsolute(root) && realpathSync(root) === root &&
    !contains(root, dirname(output)) && !contains(dirname(output), root),
  'Backup generation requires a canonical configured local media tree separate from its output');
  requireBackup(groupSetting === undefined || /^(0|[1-9][0-9]*)$/.test(groupSetting), 'Invalid backup media group');
  const uid = process.geteuid!();
  assertProtectedDirectories(root, uid, true);
  const { store } = createLocalMediaStore(root, bucket, group === undefined ? undefined : { ownerUid: uid, mediaGroup: group });
  return {
    bucket,
    async read({ key, digest, bytes }: MediaObject) {
      const path = join(root, key);
      const directory = dirname(path);
      if (group === undefined) {
        const info = lstatSync(directory, privateStat);
        requireBackup(info?.isDirectory() && info.uid === uid &&
          (info.mode & 0o7777) === 0o700 && realpathSync(directory) === directory,
        'Required ready media bucket is missing or has invalid permissions');
      }
      const inspect = () => lstatSync(path, { bigint: true, throwIfNoEntry: false });
      const stat = inspect();
      requireBackup(stat && stat.isFile() && stat.nlink === 1n && stat.uid === BigInt(uid) &&
        (stat.mode & 0o7777n) === (group === undefined ? 0o600n : 0o640n) &&
        (group === undefined || stat.gid === BigInt(group)),
      'Required ready media is missing or has invalid permissions');
      const data = await store.read({ key, limit: bytes, signal: AbortSignal.timeout(12_000) }).catch(() => {
        throw new SqliteSnapshotError('Required ready media cannot be read with the configured store permissions and size bound');
      });
      const current = inspect();
      requireBackup(data && data.length === bytes && imageDigest(data) === digest && current &&
        stat.dev === current.dev && stat.ino === current.ino && stat.size === current.size &&
        stat.mtimeNs === current.mtimeNs && stat.ctimeNs === current.ctimeNs,
      'Required ready media bytes differ from inventory');
      return Buffer.from(data);
    },
  };
}

function transaction<T>(filename: string, work: (db: DatabaseSync) => T) {
  assertExclusiveAdmission(filename);
  sourceFile(filename);
  const db = new DatabaseSync(filename, { timeout: 0 });
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
    const result = work(db);
    assertExclusiveAdmission(filename);
    db.exec('COMMIT');
    return result;
  } finally { db.close(); }
}

function insertPins(filename: string, manifest: Manifest, startedAt: number, manifestDigest: string) {
  transaction(filename, db => {
    db.prepare(`INSERT INTO backup_run (id,revision,started_at,manifest_digest,file_digest)
      VALUES (?,?,?,?,?)`).run(manifest.generationId, manifest.revision, startedAt, manifestDigest, manifest.databaseSha256);
    const pin = db.prepare('INSERT INTO backup_object_pin (backup_id,object_key) VALUES (?,?)');
    for (const item of manifest.objects) pin.run(manifest.generationId, item.key);
  });
}

function finishReceipt(filename: string, manifest: Manifest, marker: ReturnType<typeof markerFor>) {
  transaction(filename, db => {
    const run = db.prepare('SELECT * FROM backup_run WHERE id=?').get(manifest.generationId);
    const pins = db.prepare('SELECT object_key FROM backup_object_pin WHERE backup_id=? ORDER BY object_key')
      .all(manifest.generationId).map(row => row.object_key);
    const complete = Number(marker.status === 'verified-local');
    requireBackup(run && run.revision === manifest.revision && run.manifest_digest === marker.manifestSha256 &&
      run.file_digest === manifest.databaseSha256 &&
      isDeepStrictEqual(pins, manifest.objects.map(item => item.key)) &&
      run.local_complete === (run.finished_at === null ? 0 : complete),
    'Backup generation receipt or same-generation pins differ');
    if (run.finished_at === null) {
      db.prepare('UPDATE backup_run SET local_complete=?, finished_at=? WHERE id=?')
        .run(complete, Math.max(Number(run.started_at), Date.now()), manifest.generationId);
    }
  });
}

async function generate(filename: string, output: string, generationId: string) {
  availableDestination(filename, output);
  const source = mediaSource(output);
  const startedAt = Date.now();
  mkdirSync(output, { mode: 0o700 });
  syncPath(dirname(output));
  return withBackupCutoff(filename, join(output, 'cutoff'), async ({ receiptSha256, verifySources }) => {
    const manifest = inspectCutoff(output, receiptSha256, generationId, source.bucket);
    const media = join(output, 'media');
    const bucket = join(media, source.bucket);
    mkdirSync(media, { mode: 0o700 });
    mkdirSync(bucket, { mode: 0o700 });
    for (const item of manifest.objects) {
      const copied = writePrivateFile(join(media, item.key), await source.read(item));
      requireFile({ bytes: item.bytes, sha256: item.digest }, copied);
    }
    syncPath(bucket);
    syncPath(media);
    const marker = markerFor(manifest);
    const copied = writePrivateFile(join(output, 'media-manifest.json'), json(manifest));
    requireBackup(copied.sha256 === marker.manifestSha256, 'Backup generation manifest differs');
    const staged = join(output, '.component.pending');
    writePrivateFile(staged, json(marker));
    requireEntries(output, ['cutoff', 'media', 'media-manifest.json', basename(staged)]);
    requireMediaEntries(output, manifest);
    syncPath(output);
    verifySources();

    // Commit the retention barrier before exposing any marker. Use a synced
    // rename within this private directory so the marker never has two links.
    insertPins(filename, manifest, startedAt, marker.manifestSha256);
    assertExclusiveAdmission(filename);
    const published = join(output, backupGenerationMarker);
    requireBackup(!lstatSync(published, privateStat), 'Backup generation marker already exists');
    renameSync(staged, published);
    syncPath(output);
    finishReceipt(filename, manifest, marker);
    return marker;
  });
}

function recover(filename: string, output: string, generationId: string) {
  sourceFile(filename);
  requirePrivateDirectory(output);
  assertProtectedDirectories(dirname(output), process.geteuid!(), true);
  assertOutsideBackupGeneration(dirname(output));
  requireBackup(!contains(dirname(filename), output) && !contains(output, filename), 'Invalid backup generation directory');
  const published = join(output, backupGenerationMarker);
  if (!lstatSync(published, privateStat)) {
    transaction(filename, db => {
      const run = db.prepare('SELECT * FROM backup_run WHERE id=?').get(generationId);
      if (!run) return;
      requireBackup(run.finished_at === null && run.local_complete === 0 && run.off_host_complete === 0 &&
        run.restore_verified_at === null, 'A finalized backup generation is missing its marker');
      db.prepare('DELETE FROM backup_object_pin WHERE backup_id=?').run(generationId);
      db.prepare('DELETE FROM backup_run WHERE id=?').run(generationId);
    });
    return { generationId, status: 'abandoned' as const };
  }
  requireEntries(output, ['cutoff', 'media', 'media-manifest.json', backupGenerationMarker]);
  const { parsed, data } = readSmallJson(published);
  requireBackup(parsed.generationId === generationId && typeof parsed.bucket === 'string' &&
    typeof parsed.cutoffReceiptSha256 === 'string', 'Backup generation marker identity differs');
  const manifest = inspectCutoff(output, parsed.cutoffReceiptSha256, generationId, parsed.bucket);
  const marker = markerFor(manifest);
  requireBackup(data.equals(json(marker)), 'Backup generation marker differs from its evidence');
  withPrivateFile(join(output, 'media-manifest.json'), (_fd, meta) => {
    requireBackup(meta.sha256 === marker.manifestSha256, 'Backup generation manifest differs');
  });
  const media = join(output, 'media');
  requireMediaEntries(output, manifest);
  for (const item of manifest.objects) {
    withPrivateFile(join(media, item.key), (_fd, meta) => requireFile({ bytes: item.bytes, sha256: item.digest }, meta));
  }
  syncPath(output);
  finishReceipt(filename, manifest, marker);
  return marker;
}

export async function runBackupGenerationCli(args: string[]) {
  const [fileFlag, filename, outputFlag, output, recovery] = args;
  if ((args.length !== 4 && !(args.length === 5 && recovery === '--recover')) ||
      fileFlag !== '--file' || !filename || outputFlag !== '--output' || !output) {
    throw new SqliteSnapshotError('backup-generation requires --file FILE --output DIRECTORY [--recover]');
  }
  assertExclusiveAdmission(filename);
  const generationId = 'local-backup-' + imageDigest(json([filename, output]));
  try {
    return recovery ? recover(filename, output, generationId) : await generate(filename, output, generationId);
  } catch (error) {
    if (error instanceof SqliteSnapshotError) throw error;
    throw new SqliteSnapshotError('Backup generation failed. Verify the cutoff, media store and private output.');
  }
}
