# T-502 local backup generation

The packaged Linux worker can take one private SQLite, journal and media
capture under the same exclusive maintenance descriptor. It uses the
[fenced SQLite and journal cutoff](T-502-journal-cutoff.md) and the
[private local media store](T-504-hetzner-media-boundary.md).

## Capture

Run as the data service identity on an offline fixture or in a separately
approved environment. Use the migrated SQLite schema with durable publication
grants. Configure `DOBROVINKY_MAINTENANCE_DB`,
`DOBROVINKY_MAINTENANCE_LOCK` and `DOBROVINKY_JOURNAL_PATH` as for
`backup-cutoff`. Set `DOBROVINKY_MEDIA_DIRECTORY`,
`DOBROVINKY_MEDIA_BUCKET` and, for shared media permissions,
`DOBROVINKY_MEDIA_GROUP_GID` to the local writer's settings. The configured
media root must be canonical, protected and separate from the output tree.
The bucket and source files must have the owner's exact permissions
(0700/0600 for owner-only storage, or 02750/0640 with the configured group).
The operation only reads single-link, regular files. All cooperative
writers, including retention and storage mutations, must obey the same
gate. Read-only clients can continue.

```sh
dobrovinky-worker backup-generation --file /data/news.sqlite \
  --output /private-export/checkpoint-2026-12-05
```

Use a previously unused canonical output under a preexisting 0700,
owner-controlled parent outside the source trees and any earlier generation.
Once a component marker exists, `backup-generation`, `backup-cutoff` and
`sqlite-snapshot` reject destinations anywhere beneath it. The recognizable
generation layout also protects the tree if the marker is damaged or missing.
Use a sibling directory for another capture. Make room for one full SQLite
copy, both journal cutoffs and one independent copy of the listed
media. D-043 plans one temporary capture at a time on Hetzner and the
two latest verified full generations off-host. Keep the preceding verified
backup until its replacement passes the transfer checks. Include archive
scratch space when checking free disk. [Capacity plan](../architecture/capacity.md#workload-envelope)

The worker processes one media object at a time with the existing rendition
size bounds and the 8 GB physical media budget. Gate contention exits 75,
and missing or invalid gate configuration exits 78.

The private output contains:

- `cutoff/` with the verified SQLite snapshot, the cutoff receipt and each
  journal found at the cutoff. The receipt binds byte lengths, digests,
  revision, journal frame counts and any unverified journal tails.
- `media/` with the configured bucket and one 0600 copy per unique ready
  key. Inventory comes from all retained renditions and durable grants in
  the witnessed snapshot, including held images and grant-only keys after
  withdrawal. Older backup-only pins contribute zero current media keys.
- `media-manifest.json` with the cutoff receipt hash, copied keys, digests
  and byte counts, non-ready references, reserved or unknown PUT, COPY and
  DELETE rows, failed deletes still in the deleting state, unmatched or
  conflicting complete object journal frames, and journals with
  incomplete final frames. Foreign-key corruption fails the underlying
  cutoff. A required ready file with missing bytes,
  a permissions mismatch, or different metadata, length or digest fails
  this attempt.
- `component.json` with the generation identity, manifest and cutoff
  receipt hashes and the local component status. The file appears only
  after the private copies and the generation's retention pins are durable.

`verified-local` records verified files and no unresolved storage records
or journal tails identified by this operation. `needs-reconciliation`
records verified available bytes and explicit outstanding evidence. A complete
object frame matches a reservation only when its canonical accounting
fingerprint and creation timestamp match the captured row. The fingerprint
includes normalized prospective live media and the recovery flag. Malformed
object frames fail verification. The operator still needs to reconcile the
copied journals, including any post-snapshot actions and unsettled model
accounting, before relying on restored operation. Journal replay, provider
settlement, encryption,
transfer, restore and automatic expiry are separate operations.

## Interrupted capture

The generation ID is derived from the exact canonical database and output
paths. Treat the directory as immutable after marker publication. The
authoritative `backup_run` and `backup_object_pin` rows live in the source
database, which registers pins after taking the SQLite snapshot. The
snapshot therefore predates this generation's rows. A future recovery
protocol must explicitly reconcile the manifest, pin records and any older
retained generations with the restored catalogue. Off-host completion and
restore verification require separate receipts.

The worker syncs the files and directories, checks the original cutoff
sources and fence, then commits the run and its exact unique pins in one
SQLite transaction. An interrupted prepared receipt has `finished_at` set
to null and `local_complete` set to 0. The worker atomically renames the
synced marker into place, syncs its directory and finalizes that row.
`finished_at` means the component marker is published.
`local_complete=1` additionally requires `verified-local` status.
`off_host_complete` and `restore_verified_at` are reserved for later
transfer and restore verification.

After an interruption, wait for the exclusive descriptor to be released
and use the original paths to reconcile only that generation:

```sh
dobrovinky-worker backup-generation --file /data/news.sqlite \
  --output /private-export/checkpoint-2026-12-05 --recover
```

- With a published marker, the worker verifies its exact bytes against a
  manifest recomputed from the copied database and journals. It verifies
  the exact directory entry sets at the component root, cutoff, media
  directory and bucket, then verifies every copied media digest and length
  and compares the recorded hashes and same-generation pins. It only
  finalizes an unfinished matching row. A verified previous row and its
  files remain intact. Verification failure preserves the pins and reports
  an error.
- Without a marker, the worker removes only this attempt's unfinished run
  and pins in a single transaction. It refuses to release pins if the source
  records a finished run whose marker is missing. This case requires an
  operator to recover the missing evidence. Treat an abandoned cutoff and
  any staged marker as private inspection material. Use a fresh output
  directory for the next capture.

A crash may leave an abandoned reservation, including `.backup-cutoff-*`
staging directly under the attempt directory or
`.component.pending`. The output is usable for this component only after
the marker, all bound artifacts and the matching source receipt verify.
Preserve earlier generations and their pins while recovering a newer one.
Physically retiring a verified generation,
disposition of abandoned output, independent archive retention and a
disposable full restore remain separate operational work.

## Verify a transferred generation

Record the full lowercase SHA-256 of the source generation's
`component.json` through a trusted channel independent of the transferred
directory. On the restore host, run the packaged worker as the identity that
owns the extracted files. Use a canonical absolute path with protected
ancestors. All directories must have mode 0700 and all files must be regular,
singly linked and mode 0600. A read-only filesystem can retain these modes.

```sh
dobrovinky-worker backup-verify --input /private-restore/received-generation \
  --marker-sha256 "$EXPECTED_MARKER_SHA256"
```

Verification authenticates the marker before parsing it and follows its
hashes to the media manifest and cutoff receipt. It checks exact directory
membership, snapshot and journal byte lengths and digests, journal frame
boundaries, and every listed media file. It reads the SQLite snapshot as
bytes and runs without source paths, database connections, maintenance
admission or filesystem writes.

On success the JSON result contains the generation ID, marker digest and
capture status. `verified-local` records a verified transfer candidate with no
media or journal reconciliation identified by capture.
`needs-reconciliation` also exits zero when every available component
verifies and its outstanding evidence is intact. Reconcile that evidence
before relying on the generation. Source receipt finalization, restore and
off-host retention each require their own checks. A validation or argument
error exits 1.

On December 5, independent review accepted `476375a` after matching the
packaged runtime to its Git source. The complete Linux amd64 package matrix
passed. The hub independently ran both result statuses and a crossed-witness
rejection on a read-only runtime and read-only transfer volume, with no source
paths or network. An initial hub matrix run exited 139 under amd64 emulation,
also observed on the older baseline. The full hub matrix passed on a native
Linux ARM diagnostic build with the same worker source. All 458 archive-enabled
tests, lint, typecheck and security checks passed. The detached fixtures
exercised a present attempts journal and an absent withdrawal journal.

## Offline verification

Build from the tracked worker Dockerfile inputs and the explicit new
operation using the [cutoff build command](T-502-journal-cutoff.md#offline-linux-verification).
Run `scripts/test/local-backup-generation.sh` through the same
network-disabled Linux amd64 fixture runner, along with
`local-backup-cutoff.sh` and `local-sqlite-snapshot.sh`.

On 2026-12-05 the corrected `104a064` package passed the generation fault
matrix in an isolated Linux amd64 image with Node 22.23.5 and fixture-only
`NODE_OPTIONS=--jitless` under emulation. The hub built and verified image
`sha256:df8956d4e6eaf684c6bfba48f635e6d3f4a6491229ede36a61180a2b8714577f`.
Independent review passed 40 database and journal tests and exercised the
damaged-ancestor rejection through all three packaged capture commands. The
first `c07c067` revision accepted a conflicting object journal frame and
permitted nested writes to a finalized generation. Its artifacts were
disposable fixtures. The corrected image passed all 458 archive-enabled
tests against its source. Native execution and full restore remain open.

The generation fixture checks shared held renditions, grant-only media,
old pins, invalid ready files, unresolved operations and gate contention.
It kills the worker during cutoff receipt publication, during media copy,
inside the pin transaction, after pin commit and after marker publication.
Recovery rejects altered receipts, copied bytes, substituted pins and
unlisted directory entries. The fixture verifies that complete object frames
with changed prospective live media or creation timestamps require
reconciliation, while equivalent normalized media entries match. It also
checks that all three capture commands reject nested output and that an
ordinary sibling capture succeeds without changing the prior files or directory
membership. The fixture covers an unrelated `component.json` and a damaged
generation marker, and exercises the existing GC admission check with the
grant-only key.

The detached checks take marker digests from the original fixtures before
copying both capture statuses into a different directory. They reject wrong
or malformed digests, altered or missing files, unlisted entries, symlinks,
hard links and loose permissions. The successful cases trap any attempted
SQLite connection or filesystem sync.

On 2026-12-05, the detached and existing recovery checks passed in the
network-disabled Linux amd64 worker image
`sha256:1cdd8ab270689c70eb2af6145b16ca929568da9d7e446d6c9302dd5a4b771440`.
A separate container with a read-only root and transfer mount verified both
statuses with only the transferred directories and their original marker
digests. The emulated runs used fixture-only `NODE_OPTIONS=--jitless`.

On 2026-12-05, the generation fixture passed with standard Node flags in
the network-disabled Linux amd64 worker image
`sha256:7d19e4cba721766ba27958827325b88fcc003f675969caebc6f34057a0f300bc`
using Node 22.23.5. The cutoff and snapshot fixtures passed on that image
with fixture-only `NODE_OPTIONS=--jitless` after intermittent exit 139
on earlier emulated runs. The snapshot fixture also passed with standard
flags on the preliminary package build.

The correction fixtures reproduced three failures on the earlier image.
Accounting replay rejected a complete PUT with altered prospective media,
but the generation reported `verified-local`. A nested generation capture
returned success, and recovery returned success after an unbound file was
added to a finalized component root.

On 2026-12-05, the corrected generation, cutoff, standalone snapshot and
maintenance gate fixtures passed on the network-disabled Linux amd64 worker image
`sha256:df8956d4e6eaf684c6bfba48f635e6d3f4a6491229ede36a61180a2b8714577f`
with fixture-only `NODE_OPTIONS=--jitless`.
