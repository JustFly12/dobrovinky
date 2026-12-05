#!/bin/sh
set -eu

# Disposable offline amd64 worker container only.
if [ "$(id -u)" -eq 0 ]; then
  mkdir -m 0755 /cutoff-gate
  touch /cutoff-gate/maintenance.lock
  chmod 0444 /cutoff-gate/maintenance.lock
  mkdir -m 0750 /cutoff-source
  mkdir -m 0700 /cutoff-output /cutoff-attempts /cutoff-signals
  chown node:node /cutoff-source /cutoff-output /cutoff-attempts /cutoff-signals
  exec setpriv --reuid=node --regid=node --clear-groups /bin/sh "$0"
fi

source=/cutoff-source
output=/cutoff-output
signals=/cutoff-signals
db=$source/news.sqlite
attempts=/cutoff-attempts/attempts.jsonl
withdrawals=$db.withdrawals.jsonl
export DOBROVINKY_MAINTENANCE_DB="$db"
export DOBROVINKY_MAINTENANCE_LOCK=/cutoff-gate/maintenance.lock
export DOBROVINKY_JOURNAL_PATH="$attempts"
worker=/usr/local/bin/dobrovinky-worker
gate=/usr/local/bin/dobrovinky-maintenance
running=
anchor=
trap 'for pid in $running $anchor; do kill -KILL "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; done' EXIT

expect_status() {
  expected=$1
  shift
  status=0
  timeout 40 "$@" >"$signals/stdout" 2>"$signals/stderr" || status=$?
  if [ "$status" != "$expected" ]; then
    echo "Expected exit $expected, got $status" >&2
    cat "$signals/stderr" >&2
    exit 1
  fi
}

wait_for() {
  attempt=0
  while [ "$attempt" -lt 160 ]; do
    [ -e "$1" ] && return
    sleep .25
    attempt=$((attempt + 1))
  done
  echo "Timed out waiting for $1" >&2
  exit 1
}

cutoff() {
  "$worker" backup-cutoff --file "$db" --output "$output/$1"
}

expect_status 0 "$worker" migrate --file "$db"
expect_status 78 env -u DOBROVINKY_MAINTENANCE_LOCK "$worker" backup-cutoff --file "$db" --output "$output/no-gate"
expect_status 1 node --import tsx worker/index.mjs backup-cutoff --file "$db" --output "$output/direct"
expect_status 1 "$gate" shared "$db" -- node --import tsx worker/index.mjs backup-cutoff --file "$db" --output "$output/shared"
touch "$signals/fake.lock"
chmod 0444 "$signals/fake.lock"
expect_status 1 env DOBROVINKY_MAINTENANCE_LOCK="$signals/fake.lock" /bin/sh -c '
  exec 9< "$DOBROVINKY_MAINTENANCE_LOCK"
  flock --exclusive 9
  exec node --import tsx worker/index.mjs backup-cutoff --file "$1" --output "$2"
' sh "$db" "$output/forged"
expect_status 1 env -u DOBROVINKY_JOURNAL_PATH "$worker" backup-cutoff --file "$db" --output "$output/unconfigured"
[ -z "$(ls -A "$output")" ]

# An ordinary migrated database must also work without a WAL holder.
cutoff idle >"$signals/idle.stdout"
[ -f "$output/idle/receipt.json" ]

# This fixture keeps both SQLite handles alive and disables auto-checkpoint.
# The SQL state exists only in committed WAL until the cutoff captures it.
before=$(sha256sum "$db")
node - "$db" "$signals" <<'JS' &
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const [file, signals] = process.argv.slice(2);
const db = new DatabaseSync(file);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
  BEGIN;
  UPDATE site_state SET revision=7;
  UPDATE public_state SET revision=7;
  UPDATE cost_control SET frozen=1;
  INSERT INTO cost_period (period, cap, reserved, unknown) VALUES ('fixture', 1000, 99, 99);
  INSERT INTO llm_usage (request_id, payload_digest, logical_work_id, purpose, model, price_version,
    max_input, max_output, max_other, bound, status, reserved_at)
    VALUES ('fixture-unknown', 'fixture', 'fixture', 'summary', 'offline', 'fixture', 5, 5, 0, 99, 'unknown', 1);
  INSERT INTO usage_period VALUES ('fixture-unknown', 'fixture');
  UPDATE quota_control SET frozen=1;
  INSERT INTO quota_window (service, period, starts_at, ends_at, measured_at, valid_until,
    allocated_bytes, measured_bytes, peak_bytes, limit_a, limit_b, observed_a, observed_b, recovery_a, recovery_b)
    VALUES ('r2', 'fixture', 0, 100, 1, 100, 1000, 0, 0, 10, 10, 0, 0, 0, 0);
  INSERT INTO object_operation (id, payload_digest, period, kind, class, key, digest, bytes, status, created_at)
    VALUES ('fixture-object', 'fixture', 'fixture', 'put', 'A', 'fixture-key', NULL, 42, 'unknown', 2);
  COMMIT;`);
const reader = new DatabaseSync(file, { readOnly: true });
reader.exec('BEGIN');
reader.prepare('SELECT revision FROM site_state').get();
fs.writeFileSync(signals + '/wal-ready', '');
setInterval(() => {}, 250);
JS
anchor=$!
wait_for "$signals/wal-ready"
[ -s "$db-wal" ]
[ "$before" = "$(sha256sum "$db")" ]

cutoff absent >"$signals/absent.stdout"

# Build frames independently and preserve an incomplete multibyte withdrawal.
node - "$attempts" "$withdrawals" "$signals" <<'JS'
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const [attempts, withdrawals, signals] = process.argv.slice(2);
function frame(entry) {
  const payload = JSON.stringify(entry);
  return Buffer.from(JSON.stringify({
    version: 1, payload, checksum: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
  }) + '\n');
}
const usage = frame({ kind: 'usage', at: 1, attempt: {
  requestId: 'fixture-unknown', logicalWorkId: 'fixture', purpose: 'summary',
  model: 'offline', priceVersion: 'fixture', maxInputTokens: 5, maxOutputTokens: 5, otherBillableUnits: 0,
  boundMicroUsd: 99, possibleChargedDays: ['2026-12-05'],
} });
const object = frame({ kind: 'object', at: 2, attempt: {
  id: 'fixture-object', period: 'fixture', kind: 'put', key: 'fixture-key', digest: '0'.repeat(64), bytes: 42,
} });
const withdrawal = frame({ kind: 'withdrawal', at: 3, intent: {
  requestId: 'a1f92dc1-9af0-42bb-9ea1-a7ee489b600f', actor: 'fixture', targetKind: 'article', targetId: 'fixture-article',
  reason: 'ověření',
} });
const output = { mode: 0o600 };
fs.writeFileSync(attempts, Buffer.concat([usage, object]), output);
fs.writeFileSync(withdrawals, withdrawal, output);
fs.writeFileSync(signals + '/object', object, output);
fs.writeFileSync(signals + '/withdrawal', withdrawal, output);
fs.writeFileSync(signals + '/withdrawal-tail', withdrawal.subarray(0, withdrawal.indexOf(Buffer.from('ě')) + 1), output);
JS
cutoff complete >"$signals/complete.stdout"
cmp "$attempts" "$output/complete/attempts.jsonl"
cmp "$withdrawals" "$output/complete/withdrawals.jsonl"
head -c -1 "$signals/object" >>"$attempts"
cat "$signals/withdrawal-tail" >>"$withdrawals"
cutoff torn >"$signals/torn.stdout"
cmp "$attempts" "$output/torn/attempts.jsonl"
cmp "$withdrawals" "$output/torn/withdrawals.jsonl"
cp "$signals/withdrawal" "$withdrawals"
cp "$attempts" "$signals/torn-attempts"
: >"$attempts"
cutoff empty >"$signals/empty.stdout"
mv "$signals/torn-attempts" "$attempts"

node - "$output" "$signals" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const [output, signals] = process.argv.slice(2);
for (const name of ['absent', 'complete', 'torn']) {
  const dir = output + '/' + name;
  const receipt = JSON.parse(fs.readFileSync(dir + '/receipt.json', 'utf8'));
  const checkFile = ({ file, bytes, sha256 }) => {
    const path = dir + '/' + file;
    const data = fs.readFileSync(path);
    assert.equal(bytes, data.length);
    assert.equal(sha256, createHash('sha256').update(data).digest('hex'));
    assert.equal(fs.statSync(path).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path).nlink, 1);
  };
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(receipt.version, 1);
  assert.equal(receipt.kind, 'dobrovinky-sqlite-journal-cutoff');
  assert.equal(receipt.database.state.revision, 7);
  assert.equal(receipt.database.file, 'snapshot.sqlite');
  checkFile(receipt.database);
  assert.equal(fs.statSync(dir + '/receipt.json').mode & 0o777, 0o600);
  assert.equal(fs.statSync(dir + '/receipt.json').nlink, 1);
  const result = JSON.parse(fs.readFileSync(signals + '/' + name + '.stdout', 'utf8'));
  assert.deepEqual(result, { receiptSha256: createHash('sha256').update(fs.readFileSync(dir + '/receipt.json')).digest('hex') });
  const db = new DatabaseSync(dir + '/snapshot.sqlite', { readOnly: true });
  assert.equal(db.prepare('SELECT frozen FROM cost_control').get().frozen, 1);
  assert.equal(db.prepare('SELECT unknown FROM cost_period').get().unknown, 99);
  assert.equal(db.prepare('SELECT status FROM llm_usage').get().status, 'unknown');
  assert.equal(db.prepare('SELECT frozen FROM quota_control').get().frozen, 1);
  assert.equal(db.prepare('SELECT status FROM object_operation').get().status, 'unknown');
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  db.close();
  assert.deepEqual(fs.readdirSync(dir).sort(), name === 'absent' ?
    ['receipt.json', 'snapshot.sqlite'] : ['attempts.jsonl', 'receipt.json', 'snapshot.sqlite', 'withdrawals.jsonl']);
  for (const [key, file, count, tail] of [
    ['attempts', 'attempts.jsonl', 2, { status: 'missing-newline', bytes: fs.statSync(signals + '/object').size - 1 }],
    ['withdrawals', 'withdrawals.jsonl', 1, { status: 'incomplete', bytes: fs.statSync(signals + '/withdrawal-tail').size }],
  ]) {
    const journal = receipt[key];
    if (name === 'absent') {
      assert.deepEqual(journal, { status: 'absent' });
      continue;
    }
    assert.equal(journal.status, 'present');
    assert.equal(journal.file, file);
    assert.equal(journal.completeFrames, count);
    assert.deepEqual(journal.tail, name === 'torn' ? tail : null);
    checkFile(journal);
  }
}
const empty = JSON.parse(fs.readFileSync(output + '/empty/receipt.json', 'utf8'));
assert.deepEqual(empty.attempts, {
  status: 'present', file: 'attempts.jsonl', bytes: 0,
  sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  completeFrames: 0, tail: null,
});
assert.equal(fs.readFileSync(output + '/empty/attempts.jsonl').length, 0);
JS

previous=$(sha256sum "$output/torn/"*)
reject() {
  name=$1
  expect_status 1 "$worker" backup-cutoff --file "$db" --output "$output/$name"
  [ ! -e "$output/$name/receipt.json" ]
}

expect_status 1 "$worker" backup-cutoff --file "$db" --output "$output/torn"
[ "$previous" = "$(sha256sum "$output/torn/"*)" ]
mv "$attempts" "$signals/saved-attempts"
ln -s "$signals/saved-attempts" "$attempts"
reject symlink
rm "$attempts"
ln "$signals/saved-attempts" "$attempts"
reject hardlink
rm "$attempts"
mkfifo "$attempts"
reject fifo
rm "$attempts"
printf '%s\n' '{"version":1,"payload":"{}","checksum":"bad"}' >"$attempts"
chmod 0600 "$attempts"
reject checksum
truncate -s -1 "$attempts"
reject checksum-without-newline
cp "$signals/withdrawal" "$attempts"
reject withdrawal-in-attempts
cp "$signals/object" "$attempts"
cp "$signals/object" "$withdrawals"
reject attempt-in-withdrawals
cp "$signals/withdrawal" "$withdrawals"
chmod 0640 "$attempts"
reject exposed
chmod 0600 "$attempts"
ln -s /cutoff-attempts "$signals/alias"
for invalid in "$db" "$db-wal" "$withdrawals" "$signals/alias/attempts.jsonl" "$signals/absent/attempts.jsonl"; do
  expect_status 1 env DOBROVINKY_JOURNAL_PATH="$invalid" "$worker" backup-cutoff --file "$db" --output "$output/invalid"
  [ ! -e "$output/invalid/receipt.json" ]
done
chmod 0755 /cutoff-attempts
reject unprotected
chmod 0700 /cutoff-attempts
chmod 0770 "$source"
reject group-writable-database-directory
chmod 0750 "$source"

# Pause the real SQLite backup to test gate contention, bypassed journal
# mutation and interruption at deterministic points.
cat >"$signals/pause.cjs" <<'JS'
const fs = require('node:fs');
const sqlite = require('node:sqlite');
const backup = sqlite.backup;
sqlite.backup = async (...args) => {
  fs.writeFileSync('/cutoff-signals/pause-ready', '');
  while (!fs.existsSync('/cutoff-signals/pause-release')) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  return backup(...args);
};
const link = fs.linkSync;
fs.linkSync = (source, destination) => {
  if (process.env.FIXTURE_PAUSE_RECEIPT && destination.endsWith('/receipt.json')) {
    fs.writeFileSync('/cutoff-signals/receipt-ready', '');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40000);
  }
  return link(source, destination);
};
require('node:module').syncBuiltinESMExports();
JS
pause() {
  rm -f "$signals/pause-ready" "$signals/pause-release"
  NODE_OPTIONS="--require=$signals/pause.cjs" "$worker" backup-cutoff --file "$db" --output "$output/$1" &
  running=$!
  wait_for "$signals/pause-ready"
  [ ! -e "$output/$1/receipt.json" ]
}

resume_failed() {
  touch "$signals/pause-release"
  status=0
  wait "$running" || status=$?
  running=
  [ "$status" -eq 1 ]
  [ ! -e "$output/$1/receipt.json" ]
}

pause replaced
expect_status 75 "$worker" backup-cutoff --file "$db" --output "$output/busy"
expect_status 75 "$worker" migrate --file "$db"
expect_status 0 "$worker" ingestion-status --file "$db"
mv "$attempts" "$signals/replaced"
cp "$signals/replaced" "$attempts"
resume_failed replaced

pause edited
cat "$signals/object" >>"$attempts"
resume_failed edited

pause removed
rm "$attempts"
resume_failed removed

pause appeared
cp "$signals/object" "$attempts"
resume_failed appeared

rm "$attempts"
pause transient
cp "$signals/object" "$attempts"
rm "$attempts"
resume_failed transient

pause withdrawal-replaced
mv "$withdrawals" "$signals/prior-withdrawals"
cp "$signals/prior-withdrawals" "$withdrawals"
resume_failed withdrawal-replaced

pause killed
kill -KILL "$running"
status=0
wait "$running" || status=$?
running=
[ "$status" -eq 137 ]
[ ! -e "$output/killed/receipt.json" ]

cp "$signals/object" "$attempts"
FIXTURE_PAUSE_RECEIPT=1 NODE_OPTIONS="--require=$signals/pause.cjs" "$worker" backup-cutoff \
  --file "$db" --output "$output/killed-before-receipt" &
running=$!
touch "$signals/pause-release"
wait_for "$signals/receipt-ready"
[ -s "$output/killed-before-receipt/snapshot.sqlite" ]
[ -s "$output/killed-before-receipt/attempts.jsonl" ]
[ -s "$output/killed-before-receipt/withdrawals.jsonl" ]
[ ! -e "$output/killed-before-receipt/receipt.json" ]
kill -KILL "$running"
status=0
wait "$running" || status=$?
running=
[ "$status" -eq 137 ]
[ ! -e "$output/killed-before-receipt/receipt.json" ]
expect_status 0 "$gate" exclusive "$db" -- true
expect_status 1 "$worker" backup-cutoff --file "$db" --output "$output/torn"
[ "$previous" = "$(sha256sum "$output/torn/"*)" ]
printf '%s\n' 'Packaged SQLite and journal cutoff checks passed'
