# T-502 fenced SQLite snapshot

Offline database checkpoint, 2026-12-05. The Linux worker package can produce a
private, standalone SQLite copy of the authoritative database while read-only
connections continue using the source. It uses SQLite's online backup API to
include committed WAL data, with all tables and rows intact, including usage
liabilities, operator state and the refresh outbox.

## Run inside the packaged worker

Set `DOBROVINKY_MAINTENANCE_DB` to the canonical absolute source path and
`DOBROVINKY_MAINTENANCE_LOCK` to the protected lock path. Use the same lock
inode as every admitted writer and the same trusted service configuration as
the writer. The source must already exist as a regular file with one link.
Call the packaged entrypoint with these arguments.

```sh
dobrovinky-worker sqlite-snapshot --file /data/news.sqlite --output /private-export/news-2026-12-05.sqlite
```

The example output directory must already exist, be canonical, and have mode
0700 and ownership by the effective service user. Use a separate directory
tree from the source with trusted ancestors and a local filesystem that
supports hard links and directory fsync. Keep the output directory reserved
for the trusted backup operator. The final file and its SQLite sidecar names
must be unused. Target selection and service identities are trusted inputs.

The packaged command always takes exclusive gate admission before running
SQLite or touching the output. Invalid gate configuration returns 78, and
contention returns 75 immediately. The Node operation also requires the
inherited exclusive lock on the configured inode. The source is opened
read-only and scanned in a read transaction. The command checks integrity,
foreign keys, synchronized private/public state, schema and migration history,
and every table's row count against the completed copy. It rechecks source
identity and stability before publishing. The same lock remains held through
publication and cleanup.

The copy is assembled in a private temporary directory under the destination,
verified without sidecars, and synced. A hard link creates the final mode-0600
file atomically and refuses an existing path. The destination directory is
synced before success. Output contains just the schema version and table count.
The pathname, incarnation, row values and database diagnostics stay out of
command output.

## Failure and scope

Recoverable prepublication failures clean up the temporary directory and
leave the final name unused. An abrupt interruption may leave a private
`.sqlite-snapshot-*` directory. Remove confirmed abandoned staging
only after acquiring exclusive maintenance admission. If publication occurred
before a crash or directory sync failure, a complete copy may be visible even
if the command reported no success. Power loss before the directory sync may
lose that name. Verify any existing file before reusing it. Retries never
replace an existing snapshot. Linux releases the lock when its last holding
descriptor closes.

Keep this copy private. The complete backup still requires a verified journal
cutoff and post-snapshot replay, a media manifest with verified copies and pins
against GC, an authenticated encrypted off-host copy, and a full isolated
restore drill. This command creates no generation marker. The deployment
must confirm admission covers every trusted writer and storage mutation.
See the [maintenance gate](T-502-local-maintenance-gate.md), the
[single-host backup checklist](T-503-single-host-boundary.md#t-502-single-host-backup-checklist-offline-preparation-2026-12-05)
and the [prior restore rehearsal](../../ops/ingestion/README.md#offline-sqlite-restore-rehearsal).

## Offline Linux reproduction

Run from the repo root with the pinned amd64 base and lockfile installation
layer cached. The explicit context works with the legacy Docker builder as
well and excludes local data. The test only mounts its synthetic harness.

```sh
(
  set -eu
  context=$(mktemp -d)
  trap 'rm -rf "$context"' EXIT
  {
    git ls-files -- package.json package-lock.json 'lib/db/*.ts' 'lib/ingestion/*.ts' 'lib/jokes/*.ts' \
      lib/joke-fit.ts lib/joke-fit-rules.json 'lib/feed/*.ts' 'lib/images/*.ts' 'lib/web/*.ts' app/categories.ts \
      worker/index.mjs 'worker/ingestion/*.ts' 'worker/editorial/*.ts' 'worker/images/*.ts' \
      'worker/publication/*.ts' 'worker/operations/*.ts' 'worker/jokes/*.ts' scripts/db/migrate.ts \
      'db/migrations/*.sql' ops/hetzner/worker-entrypoint.sh ops/hetzner/maintenance-gate.sh ops/hetzner/worker.Dockerfile
    printf '%s\n' worker/operations/sqlite-snapshot.ts
  } | sort -u | tar -cf - -T - | tar -xf - -C "$context"
  docker build --network=none --pull=false --platform linux/amd64 \
    -f "$context/ops/hetzner/worker.Dockerfile" -t dobrovinky-worker:t502-fenced-snapshot "$context"
  docker run --rm --pull=never --platform linux/amd64 --network none --user root \
    --mount "type=bind,src=$PWD/scripts/test/local-sqlite-snapshot.sh,dst=/tmp/snapshot-test.sh,readonly" \
    --entrypoint /bin/sh dobrovinky-worker:t502-fenced-snapshot /tmp/snapshot-test.sh
)
```

The fixture drops to the packaged Node user. It holds a shared writer and
then an exclusive snapshot, checks both competing admission modes, and reads
status under the exclusive lock. A separate read transaction keeps the
committed WAL fixture available without checkpointing it to the main source
file. The fixture checks the resulting private file, liability, operator
state and outbox, then exercises retries, a corrupt staged copy, a source with
invalid foreign keys, and forced process exit before publication.

The fixture passed on Linux amd64 with Node 22.23.5 and local image
`sha256:98065a4c34410473efb39ac3ada00a02061a498afa59e96ce65d36811e1dbeb2`.
