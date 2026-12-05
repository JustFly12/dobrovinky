#!/bin/sh
set -eu

# Fixture only. No path arguments, production mounts or container network.
if [ ! -f /.dockerenv ] || [ "$(pwd)" != /app ] || [ "$#" -ne 0 ]; then
  echo 'Run in a disposable worker container.' >&2
  exit 1
fi
[ "$(ls -A /sys/class/net)" = lo ]

if [ "$(id -u)" -eq 0 ]; then
  mkdir -m 0755 /restore-admission-gate
  touch /restore-admission-gate/maintenance.lock
  chmod 0444 /restore-admission-gate/maintenance.lock
  mkdir -m 0700 /restore-admission-data
  chown node:node /restore-admission-data
  exec setpriv --reuid=node --regid=node --clear-groups /bin/sh "$0"
fi
[ "$(id -un)" = node ]
umask 077

work=/restore-admission-data
worker=/usr/local/bin/dobrovinky-worker
gate=/usr/local/bin/dobrovinky-maintenance
export DOBROVINKY_MAINTENANCE_LOCK=/restore-admission-gate/maintenance.lock

cat >"$work/drill.cjs" <<'JS'
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { dirname, join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const db = process.env.DOBROVINKY_MAINTENANCE_DB;
const lock = process.env.DOBROVINKY_MAINTENANCE_LOCK;
const worker = '/usr/local/bin/dobrovinky-worker';
const work = dirname(db);
const prior = join(work, 'prior.sqlite');
const good = join(work, 'good.sqlite');
const wrong = join(work, 'wrong.sqlite');
const rejected = join(work, 'rejected.sqlite');

function identity(stat) {
  return `${stat.dev}:${stat.ino}`;
}

function digest(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function noSidecars(file) {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    assert.equal(fs.existsSync(file + suffix), false, file + suffix);
  }
}

function verify(file, whileOpen = () => {}) {
  const connection = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(connection.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    whileOpen();
    assert.deepEqual(connection.prepare('PRAGMA foreign_key_check').all(), []);
    const { incarnation } = connection.prepare('SELECT incarnation FROM public_state WHERE singleton = 1').get();
    assert.match(incarnation, /^[a-f0-9]{32}$/);
    assert.equal(connection.prepare('SELECT incarnation FROM site_state WHERE singleton = 1').get().incarnation, incarnation);
    return incarnation;
  } finally {
    connection.close();
  }
}

function migrate(file, phase, expected) {
  const result = spawnSync(worker, ['migrate', '--file', file], {
    encoding: 'utf8', timeout: 10000,
    env: { ...process.env, DOBROVINKY_MAINTENANCE_DB: file },
  });
  assert.ifError(result.error);
  assert.equal(result.status, expected, `${phase}: ${result.stderr}`);
  if (expected === 75) assert.equal(result.stderr.trim(), 'Maintenance lock is busy');
  console.log(`${phase}: writer exit ${result.status}`);
}

function exercise(candidate, expected, rollback) {
  const original = digest(db);
  const originalInode = identity(fs.statSync(db));
  const originalIncarnation = verify(db);
  const incoming = digest(candidate);
  const incomingInode = identity(fs.statSync(candidate));
  const lockIdentity = identity(fs.statSync(lock));
  const phase = rollback ? 'injected mismatch' : 'successful install';
  function conflict(point) {
    assert.equal(identity(fs.fstatSync(9)), lockIdentity);
    assert.equal(identity(fs.statSync(lock)), lockIdentity);
    migrate(db, `${phase}, ${point}`, 75);
    noSidecars(db);
  }

  conflict('before replacement');
  fs.renameSync(db, prior);
  conflict('database path absent');
  assert.equal(fs.existsSync(db), false);
  fs.renameSync(candidate, db);
  conflict('replacement installed');
  assert.equal(identity(fs.statSync(db)), incomingInode);
  assert.equal(digest(db), incoming);
  const actual = verify(db, () => conflict('read-only verification open'));
  assert.notEqual(actual, originalIncarnation);
  assert.equal(actual === expected, !rollback, 'installed database incarnation acceptance');

  if (rollback) {
    fs.renameSync(db, rejected);
    fs.renameSync(prior, db);
    assert.equal(verify(db), originalIncarnation);
    assert.equal(identity(fs.statSync(db)), originalInode);
    assert.equal(digest(db), original);
    assert.equal(digest(rejected), incoming);
  } else {
    assert.equal(verify(prior), originalIncarnation);
    assert.equal(identity(fs.statSync(prior)), originalInode);
    assert.equal(digest(prior), original);
    assert.equal(digest(db), incoming);
  }
  conflict('verification and disposition complete, before release');
}

const action = process.argv[2];
if (action === 'setup') {
  for (const file of [db, good, wrong]) {
    migrate(file, 'fixture setup', 0);
    // Prepare standalone files as the packaged SQLite snapshot does. WAL
    // sidecar recovery is exercised separately, before any cutover candidate.
    const connection = new DatabaseSync(file);
    try {
      assert.equal(connection.prepare('PRAGMA journal_mode=DELETE').get().journal_mode, 'delete');
    } finally {
      connection.close();
    }
    noSidecars(file);
  }
  assert.equal(new Set([verify(db), verify(good), verify(wrong)]).size, 3);
} else if (action === 'exercise') {
  const mode = process.argv[3];
  assert.ok(mode === 'rollback' || mode === 'install');
  const rollback = mode === 'rollback';
  exercise(rollback ? wrong : good, verify(good), rollback);
} else {
  assert.fail('Unexpected fixture action');
}
JS

printf 'Fixture identity %s:%s, %s\n' "$(id -u)" "$(id -g)" "$(node -p 'process.version + " " + process.platform + "/" + process.arch')"
sha256sum "$gate" "$worker"
for scenario in rollback install; do
  mkdir "$work/$scenario"
  db=$work/$scenario/news.sqlite
  export DOBROVINKY_MAINTENANCE_DB="$db"
  timeout 60 node "$work/drill.cjs" setup
  timeout 60 "$gate" exclusive "$db" -- node "$work/drill.cjs" exercise "$scenario"
  timeout 15 "$worker" migrate --file "$db"
  printf '%s: writer admitted after exclusive release\n' "$scenario"
done
echo 'PASS: offline restore admission, read-only verification and rollback'
