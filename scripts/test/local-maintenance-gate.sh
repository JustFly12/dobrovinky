#!/bin/sh
set -eu

# Run only in a disposable Linux worker container as root for fixture setup.
if [ "${1:-}" != "--fixtures-ready" ]; then
  mkdir -m 0755 /gate-fixture
  touch /gate-fixture/maintenance.lock /gate-fixture/writable.lock
  chmod 0444 /gate-fixture/maintenance.lock
  chmod 0666 /gate-fixture/writable.lock
  ln -s maintenance.lock /gate-fixture/alias.lock
  mkdir -m 0777 /gate-fixture/writable-dir
  touch /gate-fixture/writable-dir/maintenance.lock
  chmod 0444 /gate-fixture/writable-dir/maintenance.lock
  mkdir -m 0700 /gate-data
  chown node:node /gate-data
  exec setpriv --reuid=node --regid=node --clear-groups /bin/sh "$0" --fixtures-ready
fi

worker=/usr/local/bin/dobrovinky-worker
gate=/usr/local/bin/dobrovinky-maintenance
data=/gate-data
db=$data/news.sqlite
lock=/gate-fixture/maintenance.lock
holder=
broker=
trap 'for pid in $holder $broker; do kill -KILL "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; done' EXIT

expect_status() {
  expected=$1
  shift
  status=0
  timeout 10 "$@" >"$data/stdout" 2>"$data/stderr" || status=$?
  if [ "$status" != "$expected" ]; then
    echo "Expected exit $expected, got $status from $*" >&2
    cat "$data/stderr" >&2
    exit 1
  fi
}

wait_for() {
  attempt=0
  while [ "$attempt" -lt 40 ]; do
    [ -e "$1" ] && return
    sleep .25
    attempt=$((attempt + 1))
  done
  echo "Timed out waiting for $1" >&2
  exit 1
}

export DOBROVINKY_MAINTENANCE_DB="$db" DOBROVINKY_MAINTENANCE_LOCK="$lock"
expect_status 78 "$worker" migrate --file "$data/wrong.sqlite"
[ ! -e "$data/wrong.sqlite" ]
expect_status 78 "$worker" migrate --file "$db" --file="$data/wrong.sqlite"
expect_status 78 "$worker" migrate --file "$data/../gate-data/news.sqlite"
newline_alias=$data/newline.sqlite
newline_target=$(printf '%s\n.' "$newline_alias")
newline_target=${newline_target%.}
ln -s "$newline_target" "$newline_alias"
expect_status 78 env DOBROVINKY_MAINTENANCE_DB="$newline_alias" "$worker" migrate --file "$newline_alias"
[ ! -e "$newline_target" ]

for invalid in "" /gate-fixture /gate-fixture/missing.lock /gate-fixture/alias.lock \
  /gate-fixture/writable.lock /gate-fixture/writable-dir/maintenance.lock; do
  expect_status 78 env DOBROVINKY_MAINTENANCE_LOCK="$invalid" "$worker" migrate --file "$db"
done
expect_status 78 env -u DOBROVINKY_MAINTENANCE_LOCK "$worker" migrate --file "$db"
expect_status 78 env -u DOBROVINKY_MAINTENANCE_DB "$worker" migrate --file "$db"
expect_status 78 "$worker" unknown --file "$db"
[ ! -e "$db" ]
[ ! -e /gate-fixture/missing.lock ]
expect_status 1 rm "$lock"
inode=$(stat -c '%d:%i' "$lock")

expect_status 0 env -u DOBROVINKY_MAINTENANCE_LOCK -u DOBROVINKY_MAINTENANCE_DB \
  "$worker" migrate --file "$data/disposable.sqlite"
expect_status 78 env -u DOBROVINKY_MAINTENANCE_LOCK -u DOBROVINKY_MAINTENANCE_DB \
  "$gate" exclusive "$db" -- true
expect_status 0 "$worker" migrate --file "$db"
ln -s "$db" "$data/db-alias.sqlite"
expect_status 78 env DOBROVINKY_MAINTENANCE_DB="$data/db-alias.sqlite" \
  "$worker" migrate --file "$data/db-alias.sqlite"

# Preload runs inside the real Node migration process. It leaves the event loop
# alive until the test releases it, and proves Node inherited the exact lock FD.
cat >"$data/holder.cjs" <<'JS'
const fs = require('node:fs');
const lock = fs.statSync(process.env.DOBROVINKY_MAINTENANCE_LOCK);
const held = fs.fstatSync(9);
if (lock.ino !== held.ino || lock.dev !== held.dev) process.exit(91);
fs.writeFileSync('/gate-data/holder-starting', String(process.pid));
fs.renameSync('/gate-data/holder-starting', '/gate-data/holder-ready');
const timer = setInterval(() => {
  if (fs.existsSync('/gate-data/holder-release')) clearInterval(timer);
}, 25);
JS
NODE_OPTIONS="--require=$data/holder.cjs" "$worker" migrate --file "$db" >"$data/writer-log" 2>&1 &
holder=$!
wait_for "$data/holder-ready"
[ "$(cat "$data/holder-ready")" = "$holder" ]
expect_status 0 "$gate" shared "$db" -- true
expect_status 75 "$gate" exclusive "$db" -- true
grep -q 'Maintenance lock is busy' "$data/stderr"
touch "$data/holder-release"
wait "$holder"
holder=
expect_status 0 "$gate" exclusive "$db" -- true

# Exclusive synthetic backup stand-in. It holds the same FD while doing
# disposable work and creates no backup or completion marker.
rm "$data/holder-ready" "$data/holder-release"
NODE_OPTIONS="--require=$data/holder.cjs" "$gate" exclusive "$db" -- node -e '' >"$data/backup-log" 2>&1 &
holder=$!
wait_for "$data/holder-ready"
[ "$(cat "$data/holder-ready")" = "$holder" ]
checksum=$(sha256sum "$db")
printf '%s\n' 'process.exit(92);' >"$data/must-not-start.cjs"
for command in migrate ingestion-seed ingestion-tick news-tick release-tick jokes-seed jokes-import withdraw; do
  expect_status 75 env NODE_OPTIONS="--require=$data/must-not-start.cjs" \
    "$worker" "$command" --file "$db"
  grep -q 'Maintenance lock is busy' "$data/stderr"
done
expect_status 75 "$gate" exclusive "$db" -- true
[ "$checksum" = "$(sha256sum "$db")" ]
[ ! -e "$db-wal" ]
[ ! -e "$db-shm" ]
expect_status 0 "$worker" ingestion-status --file "$db"
expect_status 0 "$worker" ingestion-activity --file "$db" --limit 1
DOBROVINKY_READ_BROKER_SOCKET="$data/broker.sock" \
DOBROVINKY_CURSOR_SECRET="$(node -p "require('node:crypto').randomBytes(32).toString('base64url')")" \
  "$worker" read-broker --file "$db" >"$data/broker-log" 2>&1 &
broker=$!
wait_for "$data/broker.sock"
expect_status 0 node -e '
  const socket = require("node:net").createConnection(process.argv[1]);
  socket.on("connect", () => socket.end(JSON.stringify({op: "getState"})));
  let reply = "";
  socket.on("data", chunk => { reply += chunk; });
  socket.on("end", () => { if (JSON.parse(reply).status !== 200) process.exitCode = 1; });
' "$data/broker.sock"
kill -TERM "$broker"
wait "$broker"
broker=

kill -KILL "$holder"
status=0
wait "$holder" || status=$?
holder=
[ "$status" -eq 137 ]
expect_status 0 "$worker" migrate --file "$db"
expect_status 0 "$gate" exclusive "$db" -- true
[ "$inode" = "$(stat -c '%d:%i' "$lock")" ]
echo "PASS: local maintenance admission, nonroot lock protection and process-lifetime release"
