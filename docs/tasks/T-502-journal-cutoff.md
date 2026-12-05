# T-502 SQLite and journal cutoff

Offline component checkpoint, 2026-12-05. The Linux worker package captures the
verified SQLite snapshot, including committed WAL, and both recovery journal
cutoffs under one exclusive maintenance admission. The database-only
`sqlite-snapshot` command still produces its single-file snapshot and its
original stdout summary. [Database-only snapshot](T-502-fenced-sqlite-snapshot.md)

## Take a private component

Run as the data service identity. Set `DOBROVINKY_MAINTENANCE_DB` and
`DOBROVINKY_MAINTENANCE_LOCK` to the canonical paths shared by all admitted
writers. Set `DOBROVINKY_JOURNAL_PATH` to the same canonical absolute
model/object attempt journal path used by `news-tick`. Its parent must already
exist and be owner-only. The withdrawal path is always the configured database
path followed by `.withdrawals.jsonl`. Its database directory may grant read
and search permission to the broker group, as with mode 0750. Both directories
need owner control and protected ancestors, and both journal files must have
owner-only permissions. A missing setting or unverified directory fails the
command. Authorization to run this component assumes the only
trusted storage writers use the same gate. Read-only SQLite clients can
remain available. [Maintenance gate](T-502-local-maintenance-gate.md)

```sh
dobrovinky-worker backup-cutoff --file /data/news.sqlite --output /private-export/checkpoint-2026-12-05
```

The example output directory must be unused. Its parent must already exist,
be separate from both source trees, have mode 0700, and be owned by the data
identity. Use local filesystems with working file and directory fsync and
hard links in the output parent tree. Use a fresh output directory for each
attempt. An existing output directory, including an abandoned one, prevents
reusing that name. Lock contention exits 75. Invalid gate configuration exits
78. A direct Node invocation needs the same genuine inherited exclusive lock.

The private component directory has mode 0700. Its mode-0600
`receipt.json` has kind `dobrovinky-sqlite-journal-cutoff` and version 1.
The database entry records `snapshot.sqlite`, its byte length and SHA-256,
its schema/table verification summary, and its captured database state
including revision, visibility epoch and incarnation. Each journal entry is
either `{"status":"absent"}` or `present` with its fixed filename
(`attempts.jsonl` or `withdrawals.jsonl`), byte length, SHA-256, number of
verified newline-terminated frames, and tail state. These byte lengths and
frame counts are the journal watermarks. An existing empty journal has a
zero-byte copy and a hash. The command prints only the receipt SHA-256.

The cutoff reads each journal from the same validated regular, singly linked
descriptor. It syncs the descriptor and its open parent and checks the file
and directory identities and change metadata again before receipt
publication. A changed parent invalidates the cutoff, including a transient
file appearance during an absent observation. A complete frame must pass
the existing journal version, checksum and entry validation and belong to
the correct journal. The tail has one of three states.

| Tail | Meaning |
|---|---|
| `null` | All bytes are in newline-terminated, verified frames. |
| `missing-newline` | The last bytes form a verified frame without its terminating newline. They are outside the complete-frame count and require reconciliation. |
| `incomplete` | The final bytes have a recognizable frame prefix and may contain a torn final UTF-8 code point. The bytes are unverified and require reconciliation. |

Read or recover the raw tail only on an isolated copy with the operator's
saved evidence. The cutoff performs no replay or repair. A valid checksum,
a journal's absence, and a completed component each leave existing unknown
liabilities unresolved. See the [withdrawal recovery instructions](../../ops/ingestion/README.md#recover-an-interrupted-withdrawal-journal-write).

## Failure and later assembly

The command syncs and hashes the copied bytes, syncs the component directory
and parent, checks the source identities and fence, then installs
`receipt.json` atomically and syncs the component directory again. Before the
receipt is installed, an interrupted output directory is incomplete even
when every data file is present. Ignore `.backup-cutoff-*` staging directories.
Recoverable errors remove this attempt's unpublished output. Abrupt process
exit can leave the reserved output directory and private receipt staging.
An interruption after the receipt link may leave a complete component even
with no success message. Power loss before the final directory sync can lose
the receipt name. Verify the receipt and every file length and digest before
accepting surviving material. Linux releases admission when its last holding
descriptor closes. Inspect abandoned paths under exclusive maintenance
admission before removing them.

The receipt is for later assembly of a full backup under the required fence.
It confers no generation completion state. Media inventory, media pins,
post-snapshot journal retention, independent encrypted off-host storage and
the isolated restoration drill remain separate work.
[Single-host backup checklist](T-503-single-host-boundary.md#t-502-single-host-backup-checklist-offline-preparation-2026-12-05)

## Offline Linux verification

Build with the cached, pinned Linux amd64 base and lockfile installation layer.
Use a tracked-only context with the worker Dockerfile's required inputs.

```sh
(
  set -eu
  context=$(mktemp -d)
  trap 'rm -rf "$context"' EXIT
  git ls-files -- package.json package-lock.json 'lib/db/*.ts' 'lib/ingestion/*.ts' 'lib/jokes/*.ts' \
    lib/joke-fit.ts lib/joke-fit-rules.json 'lib/feed/*.ts' 'lib/images/*.ts' 'lib/web/*.ts' app/categories.ts \
    worker/index.mjs 'worker/ingestion/*.ts' 'worker/editorial/*.ts' 'worker/images/*.ts' \
    'worker/publication/*.ts' 'worker/operations/*.ts' 'worker/jokes/*.ts' scripts/db/migrate.ts \
    'db/migrations/*.sql' ops/hetzner/worker-entrypoint.sh ops/hetzner/maintenance-gate.sh ops/hetzner/worker.Dockerfile \
    | tar -cf - -T - | tar -xf - -C "$context"
  docker build --network=none --pull=false --platform linux/amd64 \
    -f "$context/ops/hetzner/worker.Dockerfile" -t dobrovinky-worker:t502-journal-cutoff "$context"
  for fixture in local-backup-cutoff local-sqlite-snapshot; do
    docker run --rm -i --pull=never --platform linux/amd64 --network none --user root \
      --entrypoint /bin/sh dobrovinky-worker:t502-journal-cutoff \
      -c 'cat >/tmp/fixture.sh && exec /bin/sh /tmp/fixture.sh' < "scripts/test/$fixture.sh"
  done
)
```

The fixture sets up disposable paths as root, then exercises the actual
packaged worker as the non-root Node identity. It checks hashes and exact
journal bytes, retained committed WAL and unknown liability, journal type,
file permissions and aliases, untrusted or missing paths, concurrent source
changes, lock contention, access to read-only status, interrupted publication
and protection of a previously completed component.

Both packaged fixtures passed on Linux amd64 with Node 22.23.5 and local image
`sha256:980a9841498eae1a9515603356c52f8ea591f9517163e6b324b11ba7e92db43c`.
Independent review also verified rejection of a database mutation that kept its
row counts and a complete surviving receipt after a process was killed just
after the receipt link. The hub rebuilt the same image from `c7df840` and
matched the packaged code to the Git blobs. Two local emulated runs hit exit
139 and a fixture wait timeout respectively. The repository-mounted cutoff
fixture passed on retry. Native host and power-loss behavior remain open.
