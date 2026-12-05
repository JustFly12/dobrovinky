#!/bin/sh
set -eu

# Disposable offline worker container only. Fixture dependencies arrive separately
# from the worker image, under /app, and the fixture takes no data paths.
if [ ! -f /.dockerenv ] || [ "$(pwd)" != /app ] || [ "$#" -ne 0 ]; then
  echo "Run the fixture in the disposable worker container." >&2
  exit 1
fi
[ "$(ls -A /sys/class/net)" = lo ]

if [ "$(id -u)" -eq 0 ]; then
  mkdir -m 0755 /restore-gate
  touch /restore-gate/maintenance.lock
  chmod 0444 /restore-gate/maintenance.lock
  mkdir -m 0700 /restore-fixture
  chown node:node /restore-fixture
  exec setpriv --reuid=node --regid=node --clear-groups /bin/sh "$0"
fi
[ "$(id -un)" = node ]
umask 077

work=/restore-fixture
mkdir "$work/source" "$work/media" "$work/media/offline" "$work/output" "$work/witness" "$work/drill"
db="$work/source/news.sqlite"
generation="$work/output/checkpoint"
export DOBROVINKY_MAINTENANCE_DB="$db"
export DOBROVINKY_MAINTENANCE_LOCK=/restore-gate/maintenance.lock
export DOBROVINKY_JOURNAL_PATH="$work/source/attempts.jsonl"
export DOBROVINKY_MEDIA_DIRECTORY="$work/media"
export DOBROVINKY_MEDIA_BUCKET=offline
unset DOBROVINKY_MEDIA_GROUP_GID
worker=/usr/local/bin/dobrovinky-worker
gate=/usr/local/bin/dobrovinky-maintenance

cat >"$work/drill.cjs" <<'JS'
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const load = createRequire('/app/package.json');
const { publishedFixture } = load('./scripts/test/published-fixture.ts');
const { appendAttemptJournal, readAttemptJournal } = load('./lib/db/attempt-journal.ts');
const { createReader } = load('./lib/db/reader.ts');
const { createWriter } = load('./lib/db/writer.ts');
const { verifyCompleteWebP } = load('./lib/images/delivery.ts');
const { createLocalMediaStore } = load('./worker/images/local-store.ts');

const work = '/restore-fixture';
const generation = join(work, 'output/checkpoint');
const witness = join(work, 'witness');
const drill = join(work, 'drill');
const target = join(drill, 'target');
const source = process.env.DOBROVINKY_MAINTENANCE_DB;
const attemptsPath = process.env.DOBROVINKY_JOURNAL_PATH;
const withdrawalPath = source + '.withdrawals.jsonl';
const targetDb = file => ({ kind: 'local', filename: file });
const fixtureTime = Date.UTC(2026, 10, 29, 12);
const interval = 15 * 60_000;
const cutoffAt = fixtureTime + 5 * interval;
const afterAt = cutoffAt + 1_000;
const month = '2026-11';
const bucket = 'offline';
const mediaDeliveryOrigin = 'https://generation-restore.example.org';
const makeReader = filename => createReader(targetDb(filename), {
  clock: () => afterAt, cursorKey: Buffer.alloc(32, 7),
});
const makeWriter = filename => createWriter(targetDb(filename), {
  clock: () => afterAt, mediaDeliveryOrigin,
});
const claim = writer => writer.claim({ job: 'generation-drill', owner: 'fixture', dueAt: afterAt, ttlMs: 60_000 });
const hash = data => createHash('sha256').update(data).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const kept = 'restore-kept';
const preWithdrawn = 'restore-pre-withdrawn';
const postWithdrawn = ['restore-article', 'restore-source', 'restore-publisher-one', 'restore-publisher-two'];
const independent = { id: 'independent', domain: 'independent.example.org' };
const intent = (phase, targetKind, targetId) => ({
  requestId: phase + '-' + targetKind, actor: 'fixture', targetKind, targetId, reason: 'synthetic restore rehearsal',
  ...(targetKind === 'publisher' ? { publisherDomain: 'publisher.example.org' } : {}),
});
const usage = {
  requestId: 'late-usage', logicalWorkId: 'fixture', purpose: 'summary', model: 'offline', priceVersion: 'fixture',
  maxInputTokens: 10, maxOutputTokens: 10, otherBillableUnits: 0, boundMicroUsd: 99,
  possibleChargedDays: ['2026-11-29'],
};
const objectDigest = hash('synthetic unknown upload');
const object = {
  id: 'late-upload', period: bucket, kind: 'put', key: bucket + '/' + objectDigest + '.webp',
  digest: objectDigest, bytes: 42,
};

function readPrivate(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid() &&
      (stat.mode & 0o7777) === 0o600, 'expected a private, single-link regular file: ' + file);
    const data = fs.readFileSync(fd);
    assert.equal(data.length, stat.size);
    return data;
  } finally { fs.closeSync(fd); }
}

function exactDirectory(dir, names) {
  const stat = fs.lstatSync(dir);
  assert.ok(stat.isDirectory() && stat.uid === process.getuid() && (stat.mode & 0o7777) === 0o700);
  assert.equal(fs.realpathSync(dir), dir);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...names].sort());
}

function verifyBytes(data, bytes, digest) {
  assert.equal(data.length, bytes);
  assert.equal(hash(data), digest);
}

function witnessedDigest(name) {
  const digest = readPrivate(join(witness, name + '.sha256')).toString().trim();
  assert.match(digest, hex);
  return digest;
}

function verifyComponent(root, expectedMarker, authoredMedia) {
  // Read only from this closed, private fixture generation. The marker witness
  // is recorded outside it by sha256sum before the post-cutoff activity.
  const files = new Map();
  function read(name) {
    const data = readPrivate(join(root, name));
    files.set(name, data);
    return data;
  }

  const markerBytes = read('component.json');
  assert.equal(hash(markerBytes), expectedMarker, 'component marker digest differs from the witness');
  const marker = JSON.parse(markerBytes);
  assert.equal(marker.version, 1);
  assert.equal(marker.kind, 'dobrovinky-local-backup-component');
  assert.match(marker.generationId, /^local-backup-[a-f0-9]{64}$/);
  assert.equal(marker.bucket, bucket);
  assert.equal(marker.status, 'verified-local');
  exactDirectory(root, ['component.json', 'cutoff', 'media', 'media-manifest.json']);

  const manifestBytes = read('media-manifest.json');
  assert.equal(hash(manifestBytes), marker.manifestSha256);
  const manifest = JSON.parse(manifestBytes);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.generationId, marker.generationId);
  assert.equal(manifest.bucket, bucket);
  for (const list of ['unresolvedReferences', 'pendingOperations', 'unmatchedJournalObjects', 'journalTails']) {
    assert.deepEqual(manifest[list], []);
  }
  exactDirectory(join(root, 'cutoff'), ['receipt.json', 'snapshot.sqlite', 'attempts.jsonl', 'withdrawals.jsonl']);
  const receiptBytes = read('cutoff/receipt.json');
  assert.equal(hash(receiptBytes), marker.cutoffReceiptSha256);
  assert.equal(manifest.cutoffReceiptSha256, marker.cutoffReceiptSha256);
  const receipt = JSON.parse(receiptBytes);
  assert.equal(receipt.version, 1);
  assert.equal(receipt.kind, 'dobrovinky-sqlite-journal-cutoff');
  assert.equal(receipt.database.file, 'snapshot.sqlite');
  assert.equal(receipt.database.sha256, manifest.databaseSha256);
  assert.equal(receipt.database.state.revision, manifest.revision);
  verifyBytes(read('cutoff/snapshot.sqlite'), receipt.database.bytes, receipt.database.sha256);
  for (const journal of ['attempts', 'withdrawals']) {
    const info = receipt[journal];
    assert.equal(info.status, 'present');
    assert.equal(info.file, journal + '.jsonl');
    assert.equal(info.completeFrames, 1);
    assert.equal(info.tail, null);
    verifyBytes(read('cutoff/' + info.file), info.bytes, info.sha256);
  }

  const expectedMedia = authoredMedia.map(({ objectKey, digest, bytes }) => ({ key: objectKey, digest, bytes }));
  expectedMedia.sort((a, b) => a.key.localeCompare(b.key));
  assert.equal(new Set(expectedMedia.map(({ key }) => key)).size, 30);
  assert.deepEqual(manifest.objects, expectedMedia);
  exactDirectory(join(root, 'media'), [bucket]);
  exactDirectory(join(root, 'media', bucket), manifest.objects.map(({ digest }) => digest + '.webp'));
  for (const { key, digest, bytes } of manifest.objects) {
    assert.match(digest, hex);
    assert.equal(key, bucket + '/' + digest + '.webp');
    verifyBytes(read('media/' + key), bytes, digest);
  }
  return { files, receipt, marker };
}

function copyComponent(files, destination) {
  fs.mkdirSync(destination, { mode: 0o700 });
  for (const dir of ['cutoff', 'media', 'media/' + bucket]) {
    fs.mkdirSync(join(destination, dir), { mode: 0o700 });
  }
  for (const [name, data] of files) {
    fs.writeFileSync(join(destination, name), data, { mode: 0o600, flag: 'wx' });
    assert.deepEqual(readPrivate(join(destination, name)), data);
  }
}

async function seed() {
  let now = fixtureTime;
  const fixture = await publishedFixture(source, join(work, 'media', bucket), () => now, mediaDeliveryOrigin);
  const reader = makeReader(source);
  const media = [];
  try {
    await fixture.writer.putPublisher({ ...independent, name: 'Nezávislý testovací vydavatel', language: 'en', enabled: true, revision: 1 });
    await fixture.writer.putSource({
      id: 'news-three', kind: 'news', adapterKey: 'offline', adapterVersion: 'fixture',
      url: 'https://news-three.example.org/offline', language: 'en', attribution: 'Syntetický zdroj', enabled: true, revision: 1,
    });
    const stories = [
      [kept, 'news-one', independent],
      [postWithdrawn[0], 'news-one', independent],
      [postWithdrawn[1], 'news-three', independent],
      [postWithdrawn[2], 'news-one'],
      [postWithdrawn[3], 'news-two'],
      [preWithdrawn, 'news-one', independent],
    ];
    for (const [index, [slug, sourceId, publisher]] of stories.entries()) {
      now = fixtureTime + index * interval;
      await fixture.writer.heartbeat(fixture.fence, 60 * 60_000);
      const prepared = await fixture.schedule(slug, sourceId, { publisher });
      await fixture.writer.publishReady(fixture.fence, {
        articleId: slug, expectedRevision: 1, policyVersion: 'fixture',
      });
      media.push(...prepared.manifest.map(rendition => ({ slug, ...rendition })));
      if (slug === kept) {
        const { objectKey, digest, bytes, role } = prepared.manifest[0];
        appendAttemptJournal(attemptsPath, {
          kind: 'object', at: now,
          attempt: { id: 'upload-' + slug + '-' + role, period: bucket, kind: 'put', key: objectKey, digest, bytes },
        });
      }
    }

    const prior = intent('pre', 'article', preWithdrawn);
    appendAttemptJournal(withdrawalPath, { kind: 'withdrawal', at: cutoffAt, intent: prior });
    const pre = await fixture.writer.withdraw(fixture.fence, prior);
    assert.equal(pre.affectedArticles, 1);
    assert.equal(pre.at, cutoffAt);
    const state = await reader.getState();
    const cursor = (await reader.readFeed({ limit: 1 })).nextCursor;
    assert.ok(cursor);
    assert.equal((await reader.readFeed({ cursor })).state.incarnation, state.incarnation);
    assert.equal((await reader.readFeed({})).timeline.length, 5);
    assert.equal(await reader.getArticle(preWithdrawn), null);
    for (const slug of postWithdrawn) assert.ok(await reader.getArticle(slug));
    const original = await reader.getArticle(kept);
    assert.equal(original.czech.language, 'cs');
    assert.equal(original.original.language, 'en');
    assert.equal(original.publisher.url, 'https://' + independent.domain + '/' + kept);
    const baselineQuota = await fixture.writer.getQuotaBalance(bucket);
    assert.equal(baselineQuota.reservedPutBytes, 0);
    assert.equal((await fixture.writer.getCostBalance(month)).unknown, 0);
    fs.writeFileSync(join(witness, 'authored.json'),
      JSON.stringify({ state, cursor, original, media, pre, prior, baselineQuota }), { flag: 'wx' });
  } finally {
    reader.close();
    fixture.close();
  }
}

async function recordAfterCutoff() {
  const writer = makeWriter(source);
  const reader = makeReader(source);
  try {
    const fence = await claim(writer);
    assert.ok(fence);
    const actions = [
      [intent('late', 'article', postWithdrawn[0]), 1],
      [intent('late', 'source', 'news-three'), 1],
      [intent('late', 'publisher', 'p'), 2],
    ];
    for (const [action, affected] of actions) {
      appendAttemptJournal(withdrawalPath, { kind: 'withdrawal', at: afterAt, intent: action });
      assert.equal((await writer.withdraw(fence, action)).affectedArticles, affected);
    }
    assert.equal((await writer.reserveUsage(fence, usage)).created, true);
    appendAttemptJournal(attemptsPath, { kind: 'usage', at: afterAt, attempt: usage });
    assert.equal((await writer.reserveObject(fence, object)).created, true);
    appendAttemptJournal(attemptsPath, { kind: 'object', at: afterAt, attempt: object });
    assert.equal((await writer.getCostBalance(month)).reserved, 99);
    assert.equal((await writer.getQuotaBalance(bucket)).reservedPutBytes, 42);
    assert.deepEqual((await reader.readFeed({})).timeline.map(card => card.slug), [kept]);
  } finally {
    reader.close();
    writer.close();
  }
}

function checkSqlite(filename, active, incarnation, marker, restored) {
  const db = new DatabaseSync(filename, { readOnly: true });
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  try {
    assert.deepEqual(all('PRAGMA integrity_check').map(row => row.integrity_check), ['ok']);
    assert.deepEqual(all('PRAGMA foreign_key_check'), []);
    assert.deepEqual(all('SELECT version FROM schema_migration ORDER BY version').map(row => row.version),
      Array.from({ length: 12 }, (_, index) => index + 1));
    assert.deepEqual(one('SELECT * FROM site_state'), one('SELECT * FROM public_state'));
    assert.equal(one('SELECT incarnation FROM site_state').incarnation, incarnation);
    assert.equal(one('SELECT count(*) AS n FROM article').n, 6);
    assert.equal(one('SELECT count(*) AS n FROM public_article').n, active);
    assert.equal(one('SELECT count(*) AS n FROM rendition').n, 30);
    assert.equal(one('SELECT count(*) AS n FROM public_media_grant').n, 30);
    assert.equal(one('SELECT count(*) AS n FROM backup_run WHERE id=?', marker.generationId).n, 0);
    assert.equal(one('SELECT count(*) AS n FROM backup_object_pin WHERE backup_id=?', marker.generationId).n, 0);

    const publisherSources = all("SELECT DISTINCT source_id FROM source_item WHERE publisher_id='p' ORDER BY source_id");
    assert.deepEqual(publisherSources.map(row => row.source_id), ['news-one', 'news-two']);
    assert.equal(one("SELECT enabled FROM publisher WHERE id='independent'").enabled, 1);
    assert.equal(one("SELECT enabled FROM source WHERE id='news-one'").enabled, 1);
    assert.equal(one("SELECT enabled FROM source WHERE id='news-two'").enabled, 1);
    assert.equal(one("SELECT enabled FROM source WHERE id='news-three'").enabled, restored ? 0 : 1);
    assert.equal(one("SELECT enabled FROM publisher WHERE id='p'").enabled, restored ? 0 : 1);
    assert.equal(one("SELECT count(*) AS n FROM article WHERE state='withdrawn'").n, restored ? 5 : 1);
    assert.deepEqual(all('SELECT request_id FROM admin_action ORDER BY request_id').map(row => row.request_id),
      restored ? ['late-article', 'late-publisher', 'late-source', 'pre-article'] : ['pre-article']);
    assert.equal(one('SELECT status FROM llm_usage WHERE request_id=?', usage.requestId)?.status, restored ? 'unknown' : undefined);
    assert.equal(one('SELECT status FROM object_operation WHERE id=?', object.id)?.status, restored ? 'unknown' : undefined);
    if (restored) {
      assert.deepEqual(all('SELECT kind FROM public_change').map(row => row.kind), ['restore']);
    }
  } finally { db.close(); }
}

function readRetainedJournal(name, expectedKinds, component) {
  const path = join(witness, name + '.jsonl');
  const retained = readPrivate(path);
  assert.equal(hash(retained), witnessedDigest(name));
  const baseline = component.files.get('cutoff/' + name + '.jsonl');
  assert.deepEqual(retained.subarray(0, baseline.length), baseline);
  const entries = readAttemptJournal(path).slice(component.receipt[name].completeFrames);
  assert.deepEqual(entries.map(entry => entry.kind), expectedKinds);
  assert.ok(entries.every(entry => entry.at === afterAt));
  return entries;
}

async function rehearse() {
  const authored = JSON.parse(readPrivate(join(witness, 'authored.json')));
  const expectedMarker = witnessedDigest('component');
  const verify = path => verifyComponent(path, expectedMarker, authored.media);
  const component = verify(generation);
  assert.deepEqual(component.receipt.database.state, authored.state);
  assert.equal(component.receipt.database.schemaVersion, 12);
  exactDirectory(drill, []);
  copyComponent(component.files, target);
  assert.deepEqual(verify(target).files, component.files);

  // Start with an otherwise valid detached candidate. Exercise rejection before
  // destination creation, preserving both the original and the verified target.
  const candidate = join(drill, 'candidate');
  const rejected = join(drill, 'rejected');
  copyComponent(component.files, candidate);
  assert.deepEqual(verify(candidate).files, component.files);
  const markerPath = join(candidate, 'component.json');
  const acceptCandidate = () => copyComponent(verify(candidate).files, rejected);
  fs.rmSync(markerPath);
  assert.throws(acceptCandidate, { code: 'ENOENT', path: markerPath });
  assert.equal(fs.existsSync(rejected), false);
  fs.writeFileSync(markerPath, Buffer.concat([component.files.get('component.json'), Buffer.from(' ')]), { flag: 'wx' });
  assert.throws(acceptCandidate, /component marker digest differs from the witness/);
  assert.equal(fs.existsSync(rejected), false);
  assert.deepEqual(verify(generation).files, component.files);
  assert.deepEqual(verify(target).files, component.files);
  console.log('Missing marker and valid JSON with altered marker bytes rejected before target creation.');

  const snapshot = join(target, 'cutoff/snapshot.sqlite');
  const [lateUsage, lateObject] = readRetainedJournal('attempts', ['usage', 'object'], component);
  const lateWithdrawals = readRetainedJournal('withdrawals', ['withdrawal', 'withdrawal', 'withdrawal'], component);
  assert.deepEqual(lateWithdrawals.map(({ intent }) => intent.targetKind), ['article', 'source', 'publisher']);
  assert.deepEqual(lateUsage.attempt, usage);
  assert.deepEqual(lateObject.attempt, object);
  assert.deepEqual(readAttemptJournal(join(target, 'cutoff/withdrawals.jsonl')),
    [{ kind: 'withdrawal', at: cutoffAt, intent: authored.prior }]);
  assert.equal(readAttemptJournal(join(target, 'cutoff/attempts.jsonl'))[0].kind, 'object');
  checkSqlite(snapshot, 5, authored.state.incarnation, component.marker, false);

  const writer = makeWriter(snapshot);
  const reader = makeReader(snapshot);
  let state;
  try {
    assert.deepEqual(await reader.getState(), authored.state);
    assert.ok((await reader.readFeed({ cursor: authored.cursor })).timeline.length);
    assert.deepEqual(await reader.getArticle(kept), authored.original);
    for (const slug of postWithdrawn) assert.ok(await reader.getArticle(slug));

    const fence = await claim(writer);
    assert.ok(fence);
    state = await writer.beginRestoredIncarnation(fence, {
      withdrawals: lateWithdrawals.map(entry => entry.intent),
      unknownUsage: [{ at: lateUsage.at, attempt: lateUsage.attempt }],
      unknownObjects: [{ at: lateObject.at, attempt: lateObject.attempt }],
    });
    assert.match(state.incarnation, /^[a-f0-9]{32}$/);
    assert.notEqual(state.incarnation, authored.state.incarnation);
    assert.deepEqual(await reader.getState(), state);
    assert.equal(state.visibilityEpoch, authored.state.visibilityEpoch + 3);
    await assert.rejects(reader.readFeed({ cursor: authored.cursor }), { status: 409 });
    assert.equal(await reader.getChange(authored.pre.eventId), null);
    assert.deepEqual((await reader.readFeed({})).timeline.map(card => card.slug), [kept]);
    assert.deepEqual(await reader.getArticle(kept), authored.original);
    for (const slug of [preWithdrawn, ...postWithdrawn]) assert.equal(await reader.getArticle(slug), null);

    for (const period of ['2026-11-29', month]) {
      const cost = await writer.getCostBalance(period);
      assert.equal(cost.frozen, true);
      assert.equal(cost.confirmed, 0);
      assert.equal(cost.unknown, 99);
    }
    const quota = await writer.getQuotaBalance(bucket);
    assert.equal(quota.frozen, true);
    assert.equal(quota.reservedPutBytes, 42);
    assert.equal(quota.knownPhysicalBytes, authored.baselineQuota.knownPhysicalBytes);
    assert.equal(quota.usedA, authored.baselineQuota.usedA + 1);
    assert.equal(fs.existsSync(join(target, 'media', object.key)), false);
    await assert.rejects(writer.finishClaim(fence, 'success', 0), /fence/i);
    const freshFence = await writer.claim({ job: 'restore-admission', owner: 'fixture', dueAt: afterAt, ttlMs: 60_000 });
    assert.ok(freshFence);
    await assert.rejects(writer.reserveUsage(freshFence, { ...usage, requestId: 'blocked-usage' }), /budget/i);
    await assert.rejects(writer.reserveObject(freshFence, { ...object, id: 'blocked-upload' }), /quota is frozen/i);

    const { store } = createLocalMediaStore(join(target, 'media'), bucket);
    for (const { digest, role, bytes, objectKey } of authored.media) {
      assert.equal(await reader.getPublishedMediaGrant({ objectKey, digest, role }), bytes);
      const data = await store.read({ key: objectKey, limit: bytes, signal: AbortSignal.timeout(5_000) });
      verifyBytes(data, bytes, digest);
      assert.ok(await verifyCompleteWebP(data, digest));
    }
  } finally {
    reader.close();
    writer.close();
  }
  checkSqlite(snapshot, 1, state.incarnation, component.marker, true);
  assert.deepEqual(verify(generation).files, component.files);
  console.log('Schema 12, integrity ok, no foreign-key violations, 30 verified WebP objects and durable grants.');
  console.log('Five snapshot stories became one unchanged bilingual survivor; fresh synchronized incarnation and old cursor 409.');
  console.log('Recovered unknown liabilities: 99 micro-USD and 42 bytes; regular admission frozen; original generation unchanged.');
}

const action = { seed, after: recordAfterCutoff, restore: rehearse }[process.argv[2]];
action().catch(error => { console.error(error); process.exitCode = 1; });
JS

timeout 90 "$worker" migrate --file "$db"
timeout 90 "$gate" shared "$db" -- node --import tsx "$work/drill.cjs" seed
timeout 90 "$worker" backup-generation --file "$db" --output "$generation"
timeout 90 "$worker" backup-generation --file "$db" --output "$generation" --recover
sha256sum "$generation/component.json" | cut -d ' ' -f 1 >"$work/witness/component.sha256"
timeout 90 "$gate" shared "$db" -- node --import tsx "$work/drill.cjs" after
for journal in attempts withdrawals; do
  case "$journal" in
    attempts) source_journal="$DOBROVINKY_JOURNAL_PATH" ;;
    withdrawals) source_journal="$db.withdrawals.jsonl" ;;
  esac
  sha256sum "$source_journal" | cut -d ' ' -f 1 >"$work/witness/$journal.sha256"
  cp "$source_journal" "$work/witness/$journal.jsonl"
done
timeout 90 node --import tsx "$work/drill.cjs" restore
