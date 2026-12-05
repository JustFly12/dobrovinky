#!/bin/sh
set -eu

# Run only in a disposable Linux worker container.
if [ "$(id -u)" -eq 0 ]; then
  mkdir -m 0755 /snapshot-gate
  touch /snapshot-gate/maintenance.lock
  chmod 0444 /snapshot-gate/maintenance.lock
  mkdir -m 0700 /snapshot-source /snapshot-output
  chown node:node /snapshot-source /snapshot-output
  exec setpriv --reuid=node --regid=node --clear-groups /bin/sh "$0"
fi

worker=/usr/local/bin/dobrovinky-worker
gate=/usr/local/bin/dobrovinky-maintenance
source=/snapshot-source
output=/snapshot-output
db=$source/news.sqlite
snapshot=$output/news.sqlite
export DOBROVINKY_MAINTENANCE_DB="$db"
export DOBROVINKY_MAINTENANCE_LOCK=/snapshot-gate/maintenance.lock
writer=
reader=
backup=
trap 'for pid in $writer $reader $backup; do kill -KILL "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; done' EXIT

expect_status() {
  expected=$1
  shift
  status=0
  timeout 30 "$@" >"$source/stdout" 2>"$source/stderr" || status=$?
  if [ "$status" != "$expected" ]; then
    echo "Expected exit $expected, got $status" >&2
    cat "$source/stderr" >&2
    exit 1
  fi
}

wait_for() {
  attempt=0
  while [ "$attempt" -lt 120 ]; do
    [ -e "$1" ] && return
    sleep .25
    attempt=$((attempt + 1))
  done
  echo "Timed out waiting for fixture readiness" >&2
  exit 1
}

expect_status 0 "$worker" migrate --file "$db"
expect_status 78 env -u DOBROVINKY_MAINTENANCE_DB -u DOBROVINKY_MAINTENANCE_LOCK \
  "$worker" sqlite-snapshot --file "$db" --output "$snapshot"
expect_status 78 env -u DOBROVINKY_MAINTENANCE_LOCK \
  "$worker" sqlite-snapshot --file "$db" --output "$snapshot"
expect_status 78 env -u DOBROVINKY_MAINTENANCE_DB \
  "$worker" sqlite-snapshot --file "$db" --output "$snapshot"
ln -s "$db" "$source/alias.sqlite"
expect_status 78 env DOBROVINKY_MAINTENANCE_DB="$source/alias.sqlite" \
  "$worker" sqlite-snapshot --file "$source/alias.sqlite" --output "$snapshot"
expect_status 1 node --import tsx worker/index.mjs sqlite-snapshot --file "$db" --output "$snapshot"
expect_status 1 "$gate" shared "$db" -- node --import tsx worker/index.mjs \
  sqlite-snapshot --file "$db" --output "$snapshot"
[ -z "$(ls -A "$output")" ]

# A shared writer commits synthetic data after disabling auto-checkpoint. Hold
# its admission until a separate read-only SQLite transaction has seen the commit.
cat >"$source/wal.cjs" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const filename = process.env.DOBROVINKY_MAINTENANCE_DB;
const readOnly = process.argv[2] === 'reader';
const db = new DatabaseSync(filename, { readOnly });
if (readOnly) {
  db.exec('BEGIN');
} else {
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;
    BEGIN;
    CREATE TABLE fixture_wal (id INTEGER PRIMARY KEY, label TEXT NOT NULL);
    INSERT INTO fixture_wal VALUES (1, 'committed fixture record');
    UPDATE site_state SET revision=1;
    UPDATE public_state SET revision=1;
    UPDATE cost_control SET frozen=1;
    INSERT INTO cost_period (period, cap, reserved, unknown) VALUES ('fixture-period', 1000, 99, 99);
    INSERT INTO llm_usage (request_id, payload_digest, logical_work_id, purpose, model, price_version,
      max_input, max_output, max_other, bound, status, reserved_at)
      VALUES ('fixture-attempt', 'fixture', 'fixture', 'summary', 'offline', 'fixture', 5, 5, 0, 99, 'unknown', 1);
    INSERT INTO usage_period VALUES ('fixture-attempt', 'fixture-period');
    INSERT INTO job_run (job, due_at, owner, token, started_at, outcome) VALUES ('fixture-job', 1, 'fixture', 1, 1, 'hold');
    INSERT INTO refresh_event (id, incarnation, revision, kind, slugs, categories, created_at, next_retry_at)
      SELECT 'fixture-refresh', incarnation, revision, 'withdraw', '[]', '[]', 1, 1 FROM site_state;
    COMMIT;`);
}
const check = () => {
  if (db.prepare('SELECT count(*) AS total FROM fixture_wal').get().total !== 1) process.exit(91);
};
check();
const role = process.argv[2];
fs.writeFileSync('/snapshot-source/' + role + '-ready', '');
const timer = setInterval(() => {
  if (fs.existsSync('/snapshot-source/' + role + '-release')) {
    check();
    clearInterval(timer);
    db.close();
  }
}, 25);
JS
before=$(sha256sum "$db")
"$gate" shared "$db" -- node "$source/wal.cjs" writer >"$source/writer.log" 2>&1 &
writer=$!
wait_for "$source/writer-ready"
node "$source/wal.cjs" reader >"$source/reader.log" 2>&1 &
reader=$!
wait_for "$source/reader-ready"
expect_status 75 "$worker" sqlite-snapshot --file "$db" --output "$snapshot"
[ -z "$(ls -A "$output")" ]
touch "$source/writer-release"
wait "$writer"
writer=
[ -s "$db-wal" ]
[ "$before" = "$(sha256sum "$db")" ]

# Hold the actual packaged snapshot after staging and before its SQLite backup.
# The preload pauses its native backup() call via a deterministic fixture signal.
cat >"$source/pause.cjs" <<'JS'
const fs = require('node:fs');
const sqlite = require('node:sqlite');
const original = sqlite.backup;
sqlite.backup = async (...args) => {
  fs.writeFileSync('/snapshot-source/backup-ready', '');
  while (!fs.existsSync('/snapshot-source/backup-release')) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  const result = await original(...args);
  if (process.env.FIXTURE_CORRUPT_COPY) fs.truncateSync(args[1], 16);
  return result;
};
require('node:module').syncBuiltinESMExports();
JS
NODE_OPTIONS="--require=$source/pause.cjs" "$worker" sqlite-snapshot --file "$db" \
  --output "$snapshot" >"$source/backup.stdout" 2>"$source/backup.stderr" &
backup=$!
wait_for "$source/backup-ready"
[ ! -e "$snapshot" ]
expect_status 75 "$worker" migrate --file "$db"
expect_status 75 "$worker" sqlite-snapshot --file "$db" --output "$output/second.sqlite"
[ ! -e "$output/second.sqlite" ]
expect_status 0 "$worker" ingestion-status --file "$db"
touch "$source/backup-release"
wait "$backup"
backup=
touch "$source/reader-release"
wait "$reader"
reader=
[ -f "$snapshot" ]
[ "$(stat -c '%a:%h' "$snapshot")" = 600:1 ]
[ "$(ls -A "$output")" = news.sqlite ]
node - "$snapshot" "$source/backup.stdout" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[2], { readOnly: true });
assert.equal(db.prepare('SELECT label FROM fixture_wal WHERE id=1').get().label, 'committed fixture record');
assert.equal(db.prepare('SELECT revision FROM public_state').get().revision, 1);
assert.deepEqual(db.prepare('SELECT incarnation FROM site_state').get(), db.prepare('SELECT incarnation FROM public_state').get());
assert.equal(db.prepare('SELECT frozen FROM cost_control').get().frozen, 1);
assert.equal(db.prepare('SELECT unknown FROM cost_period').get().unknown, 99);
assert.equal(db.prepare('SELECT status FROM llm_usage JOIN usage_period USING (request_id)').get().status, 'unknown');
assert.equal(db.prepare('SELECT outcome FROM job_run').get().outcome, 'hold');
assert.equal(db.prepare('SELECT id FROM refresh_event WHERE acknowledged_at IS NULL').get().id, 'fixture-refresh');
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
const meta = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
assert.deepEqual(Object.keys(meta).sort(), ['schemaVersion', 'tableCount']);
assert.ok(meta.schemaVersion >= 11 && meta.tableCount > 1);
db.close();
JS

digest=$(sha256sum "$snapshot")
expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$snapshot"
[ "$digest" = "$(sha256sum "$snapshot")" ]
ln -s "$snapshot" "$output/alias.sqlite"
expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$output/alias.sqlite"
[ -L "$output/alias.sqlite" ]
rm "$output/alias.sqlite"
expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$source/direct.sqlite"
expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$output/../snapshot-output/invalid.sqlite"
chmod 0755 "$output"
expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$output/nonprivate.sqlite"
chmod 0700 "$output"
touch "$output/stale.sqlite-wal"
expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$output/stale.sqlite"
rm "$output/stale.sqlite-wal"
[ ! -e "$source/direct.sqlite" ]
[ "$(ls -A "$output")" = news.sqlite ]

# Verify cleanup after a bad staged copy and protection of the final name
# when the snapshot process is killed before publication.
expect_status 1 env FIXTURE_CORRUPT_COPY=1 NODE_OPTIONS="--require=$source/pause.cjs" \
  "$worker" sqlite-snapshot --file "$db" --output "$output/corrupt.sqlite"
[ "$(ls -A "$output")" = news.sqlite ]
rm "$source/backup-ready" "$source/backup-release"
NODE_OPTIONS="--require=$source/pause.cjs" "$worker" sqlite-snapshot --file "$db" \
  --output "$output/killed.sqlite" >"$source/killed.stdout" 2>"$source/killed.stderr" &
backup=$!
wait_for "$source/backup-ready"
kill -KILL "$backup"
status=0
wait "$backup" || status=$?
backup=
[ "$status" -eq 137 ]
[ ! -e "$output/killed.sqlite" ]
[ "$(find "$output" -mindepth 1 -maxdepth 1 -type d -name '.sqlite-snapshot-*' -perm 0700 | wc -l)" -eq 1 ]
rm -r "$output"/.sqlite-snapshot-*
expect_status 0 "$gate" exclusive "$db" -- true

# Inject an actual foreign-key violation on the disposable source only.
"$gate" shared "$db" -- node -e '
  const db = new (require("node:sqlite").DatabaseSync)(process.env.DOBROVINKY_MAINTENANCE_DB);
  db.exec("PRAGMA foreign_keys=OFF; CREATE TABLE fixture_child (parent INTEGER REFERENCES fixture_wal(id)); INSERT INTO fixture_child VALUES (99)");
  db.close();
'
expect_status 1 "$worker" sqlite-snapshot --file "$db" --output "$output/failed.sqlite"
[ "$(ls -A "$output")" = news.sqlite ]
[ "$digest" = "$(sha256sum "$snapshot")" ]
echo 'Packaged SQLite snapshot checks passed'
