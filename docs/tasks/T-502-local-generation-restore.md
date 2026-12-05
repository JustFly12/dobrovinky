# T-502 local generation restore rehearsal

This disposable fixture runs the accepted Linux worker's `backup-generation`
entrypoint and restores the verified SQLite, journal and media files into a
separate private target. It builds on the
[media generation fixtures](T-502-media-generation.md#offline-verification)
and the [SQLite restore rehearsal](../../ops/ingestion/README.md#offline-sqlite-restore-rehearsal).
It takes no operator data paths. The container starts with loopback only, uses
synthetic data, and removes all fixture artifacts on exit.

## Reproduce

Run from the repository root with the pinned worker base and lockfile install
layer already cached. The build context contains only the curated paths from
the accepted production-code commit. The fixture inputs enter the disposable
container separately and do not change the image.

```sh
(
  set -eu
  worker_commit=104a0646e6d93b6b4a46edcdd8195f10cc2d76ab
  fixture_commit=$(git log -1 --format=%H -- scripts/test/local-backup-restore.sh)
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
  mkdir "$scratch/context"

  git archive --format=tar "$worker_commit" package.json package-lock.json \
    lib/db lib/ingestion lib/jokes lib/joke-fit.ts lib/joke-fit-rules.json \
    lib/feed lib/images lib/web app/categories.ts worker/index.mjs \
    worker/ingestion worker/editorial worker/images worker/publication \
    worker/operations worker/jokes scripts/db/migrate.ts db/migrations \
    ops/hetzner/worker-entrypoint.sh ops/hetzner/maintenance-gate.sh \
    ops/hetzner/worker.Dockerfile ops/hetzner/worker.Dockerfile.dockerignore \
    >"$scratch/worker.tar"
  tar -tf "$scratch/worker.tar" >"$scratch/inputs.txt"
  if rg -v '(?:/|\.(?:ts|mjs|json|sql|sh)|/worker\.Dockerfile(?:\.dockerignore)?)$' "$scratch/inputs.txt"; then
    exit 1
  fi
  tar -xf "$scratch/worker.tar" -C "$scratch/context"
  docker build --network=none --pull=false --platform linux/amd64 \
    -f "$scratch/context/ops/hetzner/worker.Dockerfile" \
    -t dobrovinky-worker:t502-local-generation-restore "$scratch/context"
  docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' \
    dobrovinky-worker:t502-local-generation-restore

  git archive --format=tar "$fixture_commit" scripts/test/local-backup-restore.sh \
    scripts/test/published-fixture.ts >"$scratch/fixture.tar"
  docker run --rm -i --pull=never --platform linux/amd64 --network none \
    --user root -e NODE_OPTIONS=--jitless --entrypoint /bin/sh \
    dobrovinky-worker:t502-local-generation-restore \
    -c 'tar -xf - && node -p "process.version + \" \" + process.platform + \"/\" + process.arch" && exec /bin/sh scripts/test/local-backup-restore.sh' \
    <"$scratch/fixture.tar"
)
```

With a local Docker installation that has no BuildKit support, set
`DOCKER_BUILDKIT=0` for the build command. The run uses `--jitless` for the
emulated amd64 fixture, as in the
[accepted marker correction](T-502-media-generation.md#offline-verification).

## Assertions

- The existing publication fixture publishes six synthetic bilingual
  articles, then withdraws one before the cutoff. The confirmed pre-cutoff
  PUT and that withdrawal supply one complete frame in each captured journal.
  The packaged generation and its `--recover` verification run as the
  non-root data identity under the exclusive maintenance gate.
- The harness records the marker digest in a sibling witness directory
  before any post-cutoff activity. It binds the manifest, cutoff receipt,
  SQLite snapshot, both cutoff journals and every media file by the recorded
  digests and lengths. It compares all 30 media inventory entries with
  writer-produced evidence and accepts only the expected private directories
  and single-link regular files. It copies only those files and verifies
  the copied bytes. A detached candidate with an absent marker or an altered
  marker that still parses as JSON is rejected before a destination is
  created. The original generation and the previously validated target are
  rechecked after both rejections.
- Two separately retained complete journals match the exact captured byte
  prefixes. Only their verified suffix entries are replayed. Three
  post-cutoff withdrawals remove four of the five visible articles. Those
  actions target one article, one discovery source and one publisher reached
  by two sources. The independent publisher's surviving article keeps its
  original and Czech text, attribution and media. The snapshot's previous
  withdrawal remains in force.
- The real writer assigns a fresh incarnation and synchronizes the public
  and authoritative state. The original cursor works on the copied snapshot
  before replay and returns 409 afterwards. The old event and fence are
  unusable. The public change stream starts with the restore event.
- The fixture verifies schema 12, SQLite integrity and foreign keys before
  and after replay. All 30 manifested files match their exact lengths and
  SHA-256 digests, pass static WebP validation and still resolve through
  their durable media grants, including media from withdrawn articles.
  The post-cutoff upload contributes a 42-byte unresolved liability and one
  class A operation. The model attempt contributes 99 micro-USD of unknown
  daily and monthly liability. Both regular admission paths stay frozen.
  The new generation's live receipt and pins are absent from its older
  snapshot as expected.

## Verified run, 2026-12-05

The curated, network-disabled build reproduced Linux amd64 worker image
`sha256:df8956d4e6eaf684c6bfba48f635e6d3f4a6491229ede36a61180a2b8714577f`.
The final two-script fixture archive passed with Node 22.23.5 under amd64
emulation on arm64 Colima and `NODE_OPTIONS=--jitless`. A preceding attempt
with the same inputs hit an esbuild pipe failure before migration. The
identical retry completed the migration, generation and recovery entrypoints
and every restore assertion.

Independent review verified all 36 bound files and exercised same-length
corruption of each one. Every corrupt tree was rejected before opening a
destination, with the prior copy unchanged. The hub ran the exact `2085102`
fixture archive with the image above, all 458 archive-enabled tests, lint,
typecheck and security checks successfully.

## Disposition

The target is destroyed with the container. Replay leaves both retained
journals unchanged. Raw interrupted tails, repair of a detached withdrawal
journal and capture-time interruptions have separate fixtures in the
[journal cutoff](T-502-journal-cutoff.md),
[withdrawal rehearsal](../../ops/ingestion/README.md#local-article-withdrawal)
and [generation tests](T-502-media-generation.md#offline-verification).
The combined run covers local bytes and replay with complete frames.
Provider settlement, retention catalogue reconstruction, reader activation,
native production runtime behavior, encrypted transfer, independent custody
and recovery from an off-host copy require separate acceptance.
