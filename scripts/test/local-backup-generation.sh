#!/bin/sh
set -eu

# Disposable offline amd64 worker container only.
if [ "$(id -u)" -eq 0 ]; then
  mkdir -m 0755 /generation-gate
  touch /generation-gate/maintenance.lock
  chmod 0444 /generation-gate/maintenance.lock
  mkdir -m 0750 /generation-source /generation-media
  mkdir -m 0700 /generation-output /generation-attempts /generation-signals
  mkdir /generation-media/offline
  chown -R node:node /generation-source /generation-media /generation-output /generation-attempts /generation-signals
  chmod 2750 /generation-media/offline
  exec setpriv --reuid=node --regid=node --clear-groups /bin/sh "$0"
fi

source=/generation-source
output=/generation-output
signals=/generation-signals
db=$source/news.sqlite
export DOBROVINKY_MAINTENANCE_DB="$db"
export DOBROVINKY_MAINTENANCE_LOCK=/generation-gate/maintenance.lock
export DOBROVINKY_JOURNAL_PATH=/generation-attempts/attempts.jsonl
export DOBROVINKY_MEDIA_DIRECTORY=/generation-media
export DOBROVINKY_MEDIA_BUCKET=offline
export DOBROVINKY_MEDIA_GROUP_GID="$(id -g)"
worker=/usr/local/bin/dobrovinky-worker
gate=/usr/local/bin/dobrovinky-maintenance
running=
trap 'if [ -n "$running" ]; then kill -KILL "$running" 2>/dev/null || :; wait "$running" 2>/dev/null || :; fi' EXIT

expect_status() {
  expected=$1
  shift
  status=0
  timeout 45 "$@" >"$signals/stdout" 2>"$signals/stderr" || status=$?
  if [ "$status" != "$expected" ]; then
    echo "Expected exit $expected, got $status" >&2
    cat "$signals/stderr" >&2
    exit 1
  fi
}

generate() {
  "$worker" backup-generation --file "$db" --output "$output/$1"
}

expect_generation() {
  expected=$1
  name=$2
  shift 2
  expect_status "$expected" "$worker" backup-generation --file "$db" --output "$output/$name" "$@"
}

expect_status 0 "$worker" migrate --file "$db"
node - "$db" "$signals" <<'JS'
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const [file, signals] = process.argv.slice(2);
const db = new DatabaseSync(file);
const hash = data => createHash('sha256').update(data).digest('hex');
db.exec(`PRAGMA journal_mode=WAL; BEGIN;
  UPDATE site_state SET revision=7;
  UPDATE public_state SET revision=7;
  INSERT INTO source (id,kind,adapter_key,adapter_version,url,language,attribution)
    VALUES ('fixture','image','fixture','fixture','https://fixture.invalid','cs','fixture');
  INSERT INTO image (id, origin, source_id, source_page_url, asset_url, normalized_url, digest, dhash,
    width, height, focal_x, focal_y, credit, license, illustration, alt, family)
    VALUES ('held','stock','fixture','https://fixture.invalid','https://fixture.invalid/held',
      'https://fixture.invalid/held','${hash('original')}','0000000000000000',
      600,400,0.5,0.5,'fixture','fixture',1,'fixture','fixture');
  INSERT INTO quota_window (service, period, starts_at, ends_at, measured_at, valid_until,
    allocated_bytes, measured_bytes, peak_bytes, limit_a, limit_b, observed_a, observed_b, recovery_a, recovery_b)
    VALUES ('r2', 'fixture', 0, 1000000100, 1, 1000000100, 1000, 0, 0, 10, 10, 0, 0, 0, 0);
  UPDATE quota_control SET frozen=0;
  INSERT INTO backup_run (id, revision, started_at, finished_at, local_complete)
    VALUES ('old-fixture', 3, 1, 2, 1);`);
for (const name of ['shared-held', 'grant-only', 'old-pin-only', 'staged-reference', 'deleting-reference']) {
  const data = Buffer.from('RIFF fixture ' + name);
  const digest = hash(data);
  const key = 'offline/' + digest + '.webp';
  const state = ({'staged-reference': 'staged', 'deleting-reference': 'deleting'})[name] ?? 'ready';
  db.prepare('INSERT INTO stored_object (key,digest,bytes,state,verified_at,created_at) VALUES (?,?,?,?,?,1)')
    .run(key, digest, data.length, state, state === 'ready' ? 2 : null);
  if (state === 'ready') {
    fs.writeFileSync('/generation-media/' + key, data, { mode: 0o640 });
    fs.writeFileSync(signals + '/' + name, key);
  }
  if (name === 'shared-held' || name === 'staged-reference') {
    const roles = name === 'shared-held' ? ['thumb', 'portrait'] : ['card-wide'];
    for (const role of roles) db.prepare(`INSERT INTO rendition (image_id,role,object_key,url,digest,bytes,
      width,height,recipe_version,verified) VALUES ('held',?,?,'https://fixture.invalid/object',?,?,30,20,'fixture',1)`)
      .run(role, key, digest, data.length);
  }
  if (name === 'grant-only' || name === 'deleting-reference') {
    db.prepare(`INSERT INTO public_media_grant (digest,role,object_key,bytes) VALUES (?,'article-lead',?,?)`)
      .run(digest, key, data.length);
  }
  if (name === 'old-pin-only') db.prepare(`INSERT INTO backup_object_pin VALUES ('old-fixture',?)`).run(key);
  if (name === 'deleting-reference') db.prepare(`INSERT INTO object_operation
    (id,payload_digest,period,kind,class,key,bytes,status,created_at)
    VALUES ('pending-delete','fixture','fixture','delete','A',?,0,'unknown',3)`).run(key);
  if (name === 'deleting-reference') db.prepare(`INSERT INTO object_operation
    (id,payload_digest,period,kind,class,key,bytes,status,created_at)
    VALUES ('failed-delete','fixture','fixture','delete','A',?,0,'failed',4)`).run(key);
}
db.prepare(`INSERT INTO object_operation (id,payload_digest,period,kind,class,key,digest,bytes,status,created_at)
  VALUES ('pending-put','fixture','fixture','put','A',?,?,20,'reserved',3)`)
  .run('offline/' + '0'.repeat(64) + '.webp', '0'.repeat(64));
db.exec('COMMIT');
db.close();
const payload = JSON.stringify({ kind: 'object', at: 4, attempt: {
  id: 'journal-only-copy', period: 'fixture', kind: 'copy', key: 'offline/' + '1'.repeat(64) + '.webp',
  digest: '1'.repeat(64), bytes: 42,
} });
const line = JSON.stringify({ version: 1, payload, checksum: hash(JSON.stringify(payload)) }) + '\n';
fs.writeFileSync(process.env.DOBROVINKY_JOURNAL_PATH, line + line.slice(0, -1), { mode: 0o600 });
JS

generate reconciles

node - "$db" "$output/reconciles" "$signals" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const [file, dir, signals] = process.argv.slice(2);
const read = f => fs.readFileSync(dir + '/' + f);
const hash = data => createHash('sha256').update(data).digest('hex');
const marker = JSON.parse(read('component.json'));
const manifest = JSON.parse(read('media-manifest.json'));
const receipt = JSON.parse(read('cutoff/receipt.json'));
assert.equal(marker.status, 'needs-reconciliation');
assert.equal(marker.manifestSha256, hash(read('media-manifest.json')));
assert.equal(manifest.cutoffReceiptSha256, hash(read('cutoff/receipt.json')));
assert.equal(receipt.database.state.revision, 7);
assert.equal(receipt.attempts.completeFrames, 1);
assert.deepEqual(manifest.journalTails, ['attempts']);
for (const info of [receipt.database, receipt.attempts]) {
  const bytes = read('cutoff/' + info.file);
  assert.equal(info.bytes, bytes.length);
  assert.equal(info.sha256, hash(bytes));
}
const keys = ['shared-held', 'grant-only'].map(name => fs.readFileSync(signals + '/' + name, 'utf8')).sort();
assert.deepEqual(manifest.objects.map(x => x.key), keys);
for (const info of manifest.objects) {
  const data = read('media/' + info.key);
  assert.equal(info.digest, hash(data));
  assert.equal(info.bytes, data.length);
  assert.equal(fs.statSync(dir + '/media/' + info.key).mode & 0o7777, 0o600);
}
assert.deepEqual(manifest.unresolvedReferences.map(x => x.state).sort(), ['deleting', 'staged']);
assert.deepEqual(manifest.pendingOperations.map(x => x.id), ['failed-delete', 'pending-delete', 'pending-put']);
assert.deepEqual(manifest.unmatchedJournalObjects.map(x => x.id), ['journal-only-copy']);
const db = new DatabaseSync(file);
const run = db.prepare('SELECT * FROM backup_run WHERE id=?').get(marker.generationId);
assert.equal(run.revision, 7);
assert.equal(run.local_complete, 0);
assert.ok(run.finished_at);
assert.equal(run.manifest_digest, marker.manifestSha256);
assert.equal(run.file_digest, receipt.database.sha256);
assert.equal(run.off_host_complete, 0);
assert.equal(run.restore_verified_at, null);
assert.deepEqual(db.prepare('SELECT object_key FROM backup_object_pin WHERE backup_id=? ORDER BY object_key')
  .all(marker.generationId).map(row => row.object_key), keys);
assert.equal(db.prepare("SELECT count(*) n FROM backup_object_pin WHERE backup_id='old-fixture'").get().n, 1);
const copy = new DatabaseSync(dir + '/cutoff/snapshot.sqlite', { readOnly: true });
assert.equal(copy.prepare('SELECT count(*) n FROM backup_run WHERE id=?').get(marker.generationId).n, 0);
assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
copy.close();
db.close();
JS

previous=$(find "$output/reconciles" -type f -exec sha256sum {} + | sort)
expect_generation 1 reconciles
expect_generation 0 reconciles --recover

file="/generation-media/$(cat "$signals/grant-only")"
cp "$file" "$signals/original"
reject() {
  expected_name=$1
  expect_generation 1 "$expected_name"
  [ ! -e "$output/$expected_name/component.json" ]
}

rm "$file"
reject missing
cp "$signals/original" "$file"
chmod 0640 "$file"
printf 'X' | dd of="$file" bs=1 count=1 conv=notrunc status=none
reject digest
cat "$signals/original" >"$file"
printf 'X' >>"$file"
reject length
cat "$signals/original" >"$file"
chmod 0644 "$file"
reject permissions
chmod 0640 "$file"
ln "$file" "$signals/hardlink"
reject hardlink
rm "$signals/hardlink"
mv "$file" "$signals/symlink-target"
ln -s "$signals/symlink-target" "$file"
reject symlink
rm "$file"
mv "$signals/symlink-target" "$file"
expect_status 1 env DOBROVINKY_MEDIA_BUCKET=other "$worker" backup-generation --file "$db" --output "$output/wrong-bucket"
expect_status 1 env DOBROVINKY_MEDIA_GROUP_GID=8888 "$worker" backup-generation --file "$db" --output "$output/wrong-group"

node - "$db" "$file" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const [file, media] = process.argv.slice(2);
const db = new DatabaseSync(file);
db.prepare('UPDATE public_media_grant SET bytes=bytes+1 WHERE object_key=?').run(media.slice('/generation-media/'.length));
db.close();
JS
reject metadata

# Clear fixture liabilities for the verified-local branch and leave prior-generation
# pins intact. The journal was checked on the safely retained first generation.
rm "$DOBROVINKY_JOURNAL_PATH"
node - "$db" "$file" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const [file, media] = process.argv.slice(2);
const db = new DatabaseSync(file);
db.prepare('UPDATE public_media_grant SET bytes=bytes-1 WHERE object_key=?').run(media.slice('/generation-media/'.length));
db.exec(`DELETE FROM object_operation;
  DELETE FROM rendition WHERE role='card-wide';
  DELETE FROM public_media_grant WHERE object_key IN (SELECT key FROM stored_object WHERE state='deleting');`);
db.close();
JS

expect_status 1 node --import tsx worker/index.mjs backup-generation --file "$db" --output "$output/direct"
expect_status 1 "$gate" shared "$db" -- node --import tsx worker/index.mjs backup-generation --file "$db" --output "$output/shared"
expect_status 78 env -u DOBROVINKY_MAINTENANCE_LOCK "$worker" backup-generation --file "$db" --output "$output/unconfigured"

cat >"$signals/pause.cjs" <<'JS'
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const stall = () => {
  fs.writeFileSync('/generation-signals/paused', '');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);
};
const open = fs.openSync, link = fs.linkSync, rename = fs.renameSync;
const prepare = DatabaseSync.prototype.prepare;
DatabaseSync.prototype.prepare = function (sql) {
  const stmt = prepare.call(this, sql);
  if (process.env.FIXTURE_PAUSE === 'pin-transaction' && sql.startsWith('INSERT INTO backup_object_pin')) {
    const run = stmt.run.bind(stmt);
    stmt.run = (...args) => { const result = run(...args); stall(); return result; };
  }
  return stmt;
};
fs.openSync = (path, ...args) => {
  if (process.env.FIXTURE_PAUSE === 'copy' && typeof path === 'string' &&
      path.startsWith('/generation-output/') && path.includes('/media/') && path.endsWith('.webp')) {
    const fd = open(path, ...args);
    stall();
    return fd;
  }
  return open(path, ...args);
};
fs.linkSync = (source, destination) => {
  if (process.env.FIXTURE_PAUSE === 'cutoff' && destination.endsWith('/cutoff/receipt.json')) stall();
  return link(source, destination);
};
fs.renameSync = (source, destination) => {
  if (destination.endsWith('/component.json') && process.env.FIXTURE_PAUSE === 'before-marker') stall();
  const result = rename(source, destination);
  if (destination.endsWith('/component.json') && process.env.FIXTURE_PAUSE === 'after-marker') stall();
  return result;
};
require('node:module').syncBuiltinESMExports();
JS

pause() {
  name=$1
  rm -f "$signals/paused"
  NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require=$signals/pause.cjs" FIXTURE_PAUSE="$name" \
    "$worker" backup-generation --file "$db" --output "$output/$name" >"$signals/paused-log" 2>&1 &
  running=$!
  for retry in $(seq 1 160); do
    [ ! -e "$signals/paused" ] || return 0
    if ! kill -0 "$running" 2>/dev/null; then break; fi
    sleep .25
  done
  cat "$signals/paused-log" >&2
  echo "Timed out waiting for $name" >&2
  exit 1
}

kill_paused() {
  kill -KILL "$running"
  status=0
  wait "$running" || status=$?
  running=
  [ "$status" -eq 137 ]
}

assert_run() {
  node - "$db" "$output/$1" "$2" <<'JS'
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const [file, path, status] = process.argv.slice(2);
const id = 'local-backup-' + createHash('sha256').update(JSON.stringify([file, path]) + '\n').digest('hex');
const db = new DatabaseSync(file, { readOnly: true });
const run = db.prepare('SELECT * FROM backup_run WHERE id=?').get(id);
const pins = db.prepare('SELECT count(*) n FROM backup_object_pin WHERE backup_id=?').get(id).n;
if (status === 'absent') {
  assert.equal(run, undefined);
  assert.equal(pins, 0);
} else {
  assert.equal(pins, 2);
  assert.equal(run.local_complete, status === 'finished' ? 1 : 0);
  assert.equal(run.finished_at === null, status === 'pending');
  assert.equal(run.off_host_complete, 0);
  assert.equal(run.restore_verified_at, null);
}
db.close();
JS
}

pause cutoff
[ ! -e "$output/cutoff/cutoff/receipt.json" ]
[ ! -e "$output/cutoff/component.json" ]
kill_paused
expect_generation 0 cutoff --recover
assert_run cutoff absent

pause copy
[ -s "$output/copy/cutoff/receipt.json" ]
[ ! -e "$output/copy/component.json" ]
expect_generation 75 busy
expect_status 75 "$worker" migrate --file "$db"
expect_status 0 "$worker" ingestion-status --file "$db"
kill_paused
expect_generation 0 copy --recover
assert_run copy absent

pause pin-transaction
[ -s "$output/pin-transaction/.component.pending" ]
[ ! -e "$output/pin-transaction/component.json" ]
assert_run pin-transaction absent
kill_paused
expect_generation 0 pin-transaction --recover
assert_run pin-transaction absent

pause before-marker
[ -s "$output/before-marker/.component.pending" ]
[ ! -e "$output/before-marker/component.json" ]
assert_run before-marker pending
kill_paused
expect_generation 0 before-marker --recover
assert_run before-marker absent
[ ! -e "$output/before-marker/component.json" ]
expect_generation 0 before-marker --recover
expect_generation 1 before-marker

pause after-marker
[ -s "$output/after-marker/component.json" ]
assert_run after-marker pending
kill_paused
marker=$(sha256sum "$output/after-marker/component.json")
manifest="$output/after-marker/media-manifest.json"
cp "$manifest" "$signals/saved-manifest"
printf 'X' >>"$manifest"
expect_generation 1 after-marker --recover
assert_run after-marker pending
cat "$signals/saved-manifest" >"$manifest"
cutoff="$output/after-marker/cutoff/receipt.json"
cp "$cutoff" "$signals/saved-cutoff"
printf 'X' >>"$cutoff"
expect_generation 1 after-marker --recover
assert_run after-marker pending
cat "$signals/saved-cutoff" >"$cutoff"
after_media="$output/after-marker/media/$(cat "$signals/grant-only")"
printf 'X' >>"$after_media"
expect_generation 1 after-marker --recover
assert_run after-marker pending
cat "$signals/original" >"$after_media"
node - "$db" "$output/after-marker/component.json" "$signals" <<'JS'
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const [file, marker, signals] = process.argv.slice(2);
const { generationId } = JSON.parse(fs.readFileSync(marker));
const grant = fs.readFileSync(signals + '/grant-only', 'utf8');
const oldPin = fs.readFileSync(signals + '/old-pin-only', 'utf8');
const db = new DatabaseSync(file);
assert.equal(db.prepare('UPDATE backup_object_pin SET object_key=? WHERE backup_id=? AND object_key=?')
  .run(oldPin, generationId, grant).changes, 1);
db.close();
JS
expect_generation 1 after-marker --recover
assert_run after-marker pending
node - "$db" "$output/after-marker/component.json" "$signals" <<'JS'
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const [file, marker, signals] = process.argv.slice(2);
const { generationId } = JSON.parse(fs.readFileSync(marker));
const grant = fs.readFileSync(signals + '/grant-only', 'utf8');
const oldPin = fs.readFileSync(signals + '/old-pin-only', 'utf8');
const db = new DatabaseSync(file);
assert.equal(db.prepare('UPDATE backup_object_pin SET object_key=? WHERE backup_id=? AND object_key=?')
  .run(grant, generationId, oldPin).changes, 1);
db.close();
JS
expect_generation 0 after-marker --recover
assert_run after-marker finished
[ "$marker" = "$(sha256sum "$output/after-marker/component.json")" ]
expect_generation 0 after-marker --recover
expect_generation 1 after-marker
mv "$output/after-marker/component.json" "$signals/saved-marker"
expect_generation 1 after-marker --recover
assert_run after-marker finished
mv "$signals/saved-marker" "$output/after-marker/component.json"

generate verified
assert_run verified finished
[ "$previous" = "$(find "$output/reconciles" -type f -exec sha256sum {} + | sort)" ]

check_detached_verification() {
  mkdir -m 0700 "$signals/transferred"
  detached="$signals/transferred/component"
  # Take the witness from the source generation before copying to a new path.
  witness=$(sha256sum "$output/verified/component.json" | cut -d ' ' -f 1)
  reconcile_witness=$(sha256sum "$output/reconciles/component.json" | cut -d ' ' -f 1)
  cp -Rp "$output/verified" "$detached"
  cp -Rp "$output/reconciles" "$signals/transferred/reconcile"

  cat >"$signals/verify-read-only.cjs" <<'JS'
const fs = require('node:fs');
const sqlite = require('node:sqlite');
fs.fsyncSync = () => { throw new Error('Detached verification attempted to sync a file'); };
sqlite.DatabaseSync = class {
  constructor() { throw new Error('Detached verification attempted to open SQLite'); }
};
require('node:module').syncBuiltinESMExports();
JS
  detached_cli() {
    expected=$1
    shift
    expect_status "$expected" env DOBROVINKY_MAINTENANCE_DB="$detached/cutoff/snapshot.sqlite" \
      DOBROVINKY_MAINTENANCE_LOCK="$signals/missing-lock" \
      DOBROVINKY_JOURNAL_PATH="$signals/missing-journal" \
      DOBROVINKY_MEDIA_DIRECTORY="$signals/missing-media" \
      NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require=$signals/verify-read-only.cjs" \
      "$worker" backup-verify "$@"
  }
  verify() {
    detached_cli "$1" --input "$2" --marker-sha256 "$3"
  }
  assert_detached_result() {
    node - "$signals/stdout" "$1" "$2" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const [file, status, markerSha256] = process.argv.slice(2);
const result = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.equal(result.kind, 'dobrovinky-detached-backup-verification');
assert.equal(result.status, status);
assert.equal(result.markerSha256, markerSha256);
assert.match(result.generationId, /^local-backup-[a-f0-9]{64}$/);
JS
  }

  verify 0 "$detached" "$witness"
  assert_detached_result verified-local "$witness"
  verify 0 "$signals/transferred/reconcile" "$reconcile_witness"
  assert_detached_result needs-reconciliation "$reconcile_witness"
  verify 1 "$detached" "$reconcile_witness"
  verify 1 "$detached" "$(printf '%s' "$witness" | tr 'a-f' 'A-F')"
  detached_cli 1 --input "$detached"
  detached_cli 1 --input "$detached" --marker-sha256 "$witness" --file "$db"

  printf '\n' >>"$detached/component.json"
  verify 1 "$detached" "$witness"
  cp -p "$output/verified/component.json" "$detached/component.json"
  for leaf in component.json media-manifest.json cutoff/receipt.json cutoff/snapshot.sqlite \
      "media/$(cat "$signals/grant-only")"; do
    artifact="$detached/$leaf"
    mv "$artifact" "$signals/saved-artifact"
    verify 1 "$detached" "$witness"
    ln -s "$signals/saved-artifact" "$artifact"
    verify 1 "$detached" "$witness"
    rm "$artifact"
    cp -p "$signals/saved-artifact" "$artifact"
    printf 'X' | dd of="$artifact" bs=1 count=1 conv=notrunc status=none
    verify 1 "$detached" "$witness"
    mv "$signals/saved-artifact" "$artifact"
  done
  reconcile_tree="$signals/transferred/reconcile"
  journal="$reconcile_tree/cutoff/attempts.jsonl"
  mv "$journal" "$signals/saved-journal"
  verify 1 "$reconcile_tree" "$reconcile_witness"
  cp -p "$signals/saved-journal" "$journal"
  printf 'X' | dd of="$journal" bs=1 count=1 conv=notrunc status=none
  verify 1 "$reconcile_tree" "$reconcile_witness"
  mv "$signals/saved-journal" "$journal"
  for directory in "$detached" "$detached/cutoff" "$detached/media" "$detached/media/offline"; do
    touch "$directory/unlisted"
    verify 1 "$detached" "$witness"
    rm "$directory/unlisted"
  done
  chmod 0644 "$detached/component.json"
  verify 1 "$detached" "$witness"
  chmod 0600 "$detached/component.json"
  ln "$detached/component.json" "$signals/linked-marker"
  verify 1 "$detached" "$witness"
  rm "$signals/linked-marker"
  ln -s "$detached" "$signals/directory-link"
  verify 1 "$signals/directory-link" "$witness"
  chmod 0755 "$detached/media/offline"
  verify 1 "$detached" "$witness"
  chmod 0700 "$detached/media/offline"
  verify 0 "$detached" "$witness"
  assert_detached_result verified-local "$witness"
  assert_run verified finished
  assert_run reconciles reconciles
}

"$gate" shared "$db" -- node --import tsx - "$db" "$(cat "$signals/grant-only")" <<'JS'
const assert = require('node:assert/strict');
const { reserveObject } = require('./lib/db/accounting.ts');
const { connect } = require('./lib/db/connection.ts');
const [filename, key] = process.argv.slice(2);
const target = connect({ kind: 'local', filename }, 'writer');
async function check() {
  try {
    await assert.rejects(target.write(tx => reserveObject(tx, 1000000000, {
      id: 'try-deleting-grant-only', period: 'fixture', kind: 'delete', key,
    })), /retained references/);
  } finally { target.close(); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
JS
expect_status 0 "$gate" exclusive "$db" -- true

check_reservation_binding() {
  "$gate" shared "$db" -- node --import tsx - "$db" "$signals" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { reserveObject, settleObject } = require('./lib/db/accounting.ts');
const { appendAttemptJournal } = require('./lib/db/attempt-journal.ts');
const { connect } = require('./lib/db/connection.ts');
const [filename, signals] = process.argv.slice(2);
const target = connect({ kind: 'local', filename }, 'writer');
async function check() {
  const refs = ['shared-held', 'grant-only'].map(name => {
    const key = fs.readFileSync(signals + '/' + name, 'utf8');
    return { key, bytes: fs.statSync('/generation-media/' + key).size };
  });
  const digest = '2'.repeat(64);
  const attempt = { id: 'real-put', period: 'fixture', kind: 'put',
    key: 'offline/' + digest + '.webp', digest, bytes: 42, prospectiveLive: refs };
  try {
    const reservation = await target.write(tx => reserveObject(tx, 5, attempt));
    assert.equal(reservation.at, 5);
    await target.write(tx => settleObject(tx, 6, attempt.id, { kind: 'failed' }));
    const matching = { ...attempt, prospectiveLive: [refs[1], refs[0], refs[0]] };
    const conflicting = { ...attempt, prospectiveLive: [refs[0]] };
    assert.equal((await target.write(tx => reserveObject(tx, reservation.at, matching, false, true))).created, false);
    await assert.rejects(target.write(tx => reserveObject(tx, reservation.at, conflicting, false, true)),
      /idempotency key conflicts/);
    for (const [name, replay, at] of [
      ['matching', matching, reservation.at],
      ['conflicting', conflicting, reservation.at],
      ['wrong-time', matching, reservation.at + 1],
    ]) appendAttemptJournal(signals + '/' + name, { kind: 'object', at, attempt: replay });
    appendAttemptJournal(signals + '/invalid-recovery', {
      kind: 'object', at: reservation.at, attempt: matching, recovery: 'false',
    });
  } finally { target.close(); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
JS

  for case_name in matching conflicting wrong-time; do
    cp "$signals/$case_name" "$DOBROVINKY_JOURNAL_PATH"
    expect_generation 0 "journal-$case_name"
    node - "$db" "$output/journal-$case_name" "$case_name" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const [file, path, name] = process.argv.slice(2);
const read = leaf => JSON.parse(fs.readFileSync(path + '/' + leaf));
const marker = read('component.json');
const manifest = read('media-manifest.json');
assert.equal(read('cutoff/receipt.json').attempts.completeFrames, 1);
const matched = name === 'matching';
assert.equal(marker.status, matched ? 'verified-local' : 'needs-reconciliation', name);
assert.deepEqual(manifest.pendingOperations, []);
assert.deepEqual(manifest.unmatchedJournalObjects.map(({ id, reason }) => [id, reason]),
  matched ? [] : [['real-put', 'conflicting-row']]);
const db = new DatabaseSync(file, { readOnly: true });
assert.equal(db.prepare('SELECT local_complete FROM backup_run WHERE id=?').get(marker.generationId).local_complete,
  Number(matched));
db.close();
JS
  done
  cp "$signals/invalid-recovery" "$DOBROVINKY_JOURNAL_PATH"
  reject journal-invalid-recovery
  rm "$DOBROVINKY_JOURNAL_PATH"
}

check_descendant_captures() {
  membership=$(find "$output/verified" -print | sort)
  digests=$(find "$output/verified" -type f -exec sha256sum {} + | sort)
  expect_generation 1 verified/nested
  expect_status 1 "$worker" backup-cutoff --file "$db" --output "$output/verified/cutoff/nested"
  expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$output/verified/media/offline/nested.sqlite"
  [ "$membership" = "$(find "$output/verified" -print | sort)" ]
  [ "$digests" = "$(find "$output/verified" -type f -exec sha256sum {} + | sort)" ]
  expect_generation 0 verified --recover
  expect_generation 0 sibling
  assert_run sibling finished

  mkdir -m 0700 "$output/unrelated"
  printf '%s\n' '{"kind":"unrelated-component"}' >"$output/unrelated/component.json"
  expect_status 0 "$worker" backup-cutoff --file "$db" --output "$output/unrelated/cutoff"
  expect_status 0 "$worker" sqlite-snapshot --file "$db" --output "$output/unrelated/unrelated.sqlite"
  expect_generation 0 unrelated/generation
  assert_run unrelated/generation finished
}

check_exact_membership() {
  expect_generation 0 exact-tree
  tree="$output/exact-tree"
  for directory in "$tree" "$tree/cutoff" "$tree/media" "$tree/media/offline"; do
    printf 'unbound fixture\n' >"$directory/extra"
    membership=$(find "$tree" -print | sort)
    digests=$(find "$tree" -type f -exec sha256sum {} + | sort)
    expect_generation 1 exact-tree --recover
    [ "$membership" = "$(find "$tree" -print | sort)" ]
    [ "$digests" = "$(find "$tree" -type f -exec sha256sum {} + | sort)" ]
    assert_run exact-tree finished
    rm "$directory/extra"
  done
  expect_generation 0 exact-tree --recover
  printf '%s\n' '{damaged marker' >"$tree/component.json"
  membership=$(find "$tree" -print | sort)
  digests=$(find "$tree" -type f -exec sha256sum {} + | sort)
  expect_generation 1 exact-tree --recover
  expect_generation 1 exact-tree/nested
  [ "$membership" = "$(find "$tree" -print | sort)" ]
  [ "$digests" = "$(find "$tree" -type f -exec sha256sum {} + | sort)" ]
  assert_run exact-tree finished
}

check_reservation_binding
check_descendant_captures
check_exact_membership
check_detached_verification
printf '%s\n' 'Packaged local backup generation and retention pin checks passed'
