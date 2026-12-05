# T-504 production package preflight

Inspected 2026-12-05 against the local source and D-036–038. This is an offline proposal, not a production image, authorization to deploy, or proof of isolation. The separate D-037 preview is unchanged.

## Package boundaries

The existing `ops/ingestion/Dockerfile` is not a production package for the selected local design. Its default invokes `news-tick --hosted`; local operation explicitly needs `news-tick --file FILE`. The Dockerfile-specific `ops/ingestion/Dockerfile.dockerignore` also restricts the context, so changing only COPY rows is insufficient. The image installs the lockfile with dev dependencies because `tsx` is the runtime loader; local SQLite uses Node's `node:sqlite` and connection.ts also imports `@libsql/client/http`. Image processing needs `sharp` and its matching Linux binaries; the raster child entry must be present. The worker's production configuration and model rates are external runtime inputs, never baked into the image. `news-tick --file` still requires local media configuration, a rates file, a journal path and model configuration; invoking it against real inputs can contact providers and is outside this preflight.

A conservative candidate package for the four requested commands is the lockfile-installed dependencies, `package.json`, `worker/index.mjs`, `worker/{ingestion,editorial,images,publication,operations}/`, `lib/{db,ingestion,jokes,feed,images,web}/`, `lib/joke-fit.ts`, `lib/joke-fit-rules.json`, `app/categories.ts`, `scripts/db/migrate.ts` and `db/migrations/`. This is a safe directory-level starting boundary, not a proven minimal transitive closure. Recheck all imports and runtime file reads on the exact image after corrections; omit tests, captures, `.local`, credentials and databases from its build context. Retain `worker/jokes/` if the generic worker CLI promises its jokes commands. Avoid copying all of `worker/` indiscriminately: review and sampling tools are not needed by these four operations.

Evidence for additions:

- `worker/index.mjs` dynamically imports `worker/operations/withdraw.ts`, absent from both current COPY list and allowlist. It dispatches `worker/publication/read-broker.ts`; that imports `lib/db/read-broker-protocol.ts`, which imports `lib/web/http.ts`, also absent. `lib/web/http.ts` imports `lib/web/paths.ts`.
- `scripts/db/migrate.ts` imports `lib/db/migrator.ts`, which reads the numbered SQL files by relative URL from `db/migrations/`; neither script nor SQL is in the image/context. Schema migrations must run as a controlled trusted operation, not automatically on reader startup.
- `worker/editorial/cli.ts` chooses local media storage when `--file` is supplied; its static imports include both local and hosted stores. Image conversion includes the child entry `worker/images/raster-child.ts`; preserve its relative path and loader. `lib/db` also uses ingestion, joke, feed and image modules even for apparently narrow commands.
- A disposable copied-files witness reproduced the current COPY selection, using the existing local `node_modules` symlink and no database or provider calls. Direct imports returned `MODULE_NOT_FOUND` for `../web/http` from the broker protocol and `ERR_MODULE_NOT_FOUND` for `worker/operations/withdraw.ts`. This is source-level evidence, not a Linux image execution or a complete dependency audit.

The D-037 preview is distinct: `ops/hetzner/preview.Dockerfile` builds the full context with a pinned linux/amd64 Node image and copies Next standalone output, static files and `public` into a nonroot reader stage. The recorded deployed image at `d7c51ab` used a separately mounted synthetic fixture and media, not production worker commands or private data. See [preview evidence](T-504-hetzner-readiness.md#d-037-hosted-preview--2026-12-05). A production reader artifact must independently prove its broker configuration and package trace; the preview does not demonstrate it.

## Proposed offline Linux acceptance

Perform only after the package and broker corrections land, in a disposable isolated Linux VM/container environment with no network, no host production mounts, no credentials and no scheduler. Record exact image digest, source commit, commands, effective UID/GID and exit codes. Use synthetic data and throwaway keys only; clean up only the disposable environment after preserving results.

1. Build the corrected worker and reader images offline from an already cached, verified base and dependency cache. Confirm explicit build context exclusions and inspect image layers/files for local data or secrets. Run migration CLI on a new temporary DB; assert schema version and that all migration SQL files were found. Exercise trusted withdrawal on a seeded synthetic released article with a canonical UUID, verify visibility changes and recovery behavior. Confirm `news-tick --file` loads its entry and dependencies using an isolated empty synthetic DB and an intentionally missing configuration that fails before any network access; this is a startup smoke test, not a successful production tick.
2. Create separate nonroot writer/broker and web identities with different UIDs. Give the broker a dedicated socket group also assigned to the web identity, but no DB group membership for web. Put database, WAL and SHM under a broker-owned private directory (e.g. mode 0700), and broker socket in a broker-owned directory with the shared socket GID and mode 0710. Verify actual numeric IDs, supplementary groups and ancestor traversal. Use a short absolute socket path; set the configured broker UID/GID on the web side to the actual broker/socket owner. The socket should be 0660; verify ownership and mode, matching the implemented checks.
3. Keep a synthetic writer connection alive in WAL mode with uncheckpointed changes so both `-wal` and `-shm` exist. As the actual web identity, attempt to open/read the DB, WAL and SHM independently and enumerate the private directory; each must fail with permission denial. Also attempt writes and creation there; require denial. As broker identity, verify the reader can open the same DB and see the expected committed public fixture. Do not rely on read-only mounts alone.
4. Start the broker with the synthetic DB and throwaway cursor key, then start the actual packaged reader as web identity using the socket and matching owner configuration. Assert a public feed and article succeed through the socket and private synthetic markers do not appear in responses. An unrelated UID must be denied socket access. Confirm direct SQLite access from the web identity remains denied while reads succeed. Exercise withdrawal via the trusted identity and verify subsequent reader requests no longer expose the withdrawn article; check stale cursor/visibility handling against existing tests.
5. Stop the broker and verify reader requests fail closed; test incorrect socket owner/mode and replacement/stale socket handling. Repeat with the actual container mount and user/group mapping proposed for deployment, including restart behavior. Record logs without keys or private data. This does not establish backup recovery, production monitoring, paid API authorization or deployment approval.

## Proposed supervision acceptance sequence — 2026-12-05

This sequence is an offline acceptance proposal for the D-036/D-038–040 production design. The older same-owner directory example above is superseded by the separate data-owner, broker and web identities in the [packaged anchor evidence](T-504-sqlite-idle-sidecars.md#packaged-read-only-anchor). Use the existing packaged commands and synthetic fixtures; the [media boundary acceptance](T-504-hetzner-media-boundary.md#synthetic-acceptance-before-production-approval) covers media cases separately.

1. A designated Dobrovinky operator verifies the reviewed artifact digests, canonical database and socket paths, schema and restore provenance, identity mappings, mount sources, permissions and ACLs before starting anything. The data owner runs `sqlite-wal-anchor --file /canonical/path/to/publication.sqlite`; wait for `SQLite WAL anchor ready`. It has a read-only SQLite handle but needs a writable private data directory for WAL sidecars. It needs no network or model credentials. A read-only root filesystem needs a private writable `/tmp` for the loader.
2. Start `read-broker --file /canonical/path/to/publication.sqlite` as the distinct broker identity with a read-only data mount, matching `DOBROVINKY_READ_BROKER_SOCKET`, `DOBROVINKY_READ_BROKER_UID` and `DOBROVINKY_READ_BROKER_GID`, and its required private cursor configuration. The data group permits broker reads of the DB and sidecars; the socket group permits only intended web access. Verify an actual broker public-state read against the expected database, not just process or sidecar presence. For media the broker receives the private store read-only under the accepted media-group and grant contract; the web receives neither data nor raw media mounts. Confirm the socket directory is broker-owned with shared socket group mode 0710 and the socket is 0660; inspect ancestors and ACLs as well.
3. Start the packaged Next reader as a third identity with the socket group only, then probe a known synthetic feed and article through the actual reader. Require expected public state, no private markers, direct DB/WAL/SHM and raw-media denial for web, and socket denial for an unrelated identity. Only after these checks may the operator admit Dobrovinky traffic. Probe failures must fail closed; process liveness is not readiness. The holder and broker restart policy must re-establish holder readiness and broker reads before admitting or restoring traffic. Verify graceful and abrupt exits, warmed-cache 503 behavior, restart and recovery with the exact packaged identities and mounts.
4. A separately authorized worker schedule may then invoke `news-tick --file /canonical/path/to/publication.sqlite` with its approved private configuration and egress policy; the offline test must not execute a real tick. The packaged maintenance gate uses shared nonblocking admission for configured authoritative writers and exclusive admission for snapshot/backup commands. Configure the same canonical `DOBROVINKY_MAINTENANCE_DB` and root-controlled `DOBROVINKY_MAINTENANCE_LOCK` for every writer: the existing lock is root:root 0444, one link, under root-owned non-group/world-writable ancestors. A conflict exits 75; do not treat it as success or bypass it. The holder and broker are deliberately outside that gate. Prevent ungated writers, and verify lock inode/mount consistency and writer concurrency in the actual runtime; the gate does not itself stop services or fence processes outside it.
5. For planned stop, cutover or rollback, the Dobrovinky operator first removes only Dobrovinky admission and disables its separately approved schedule, waits for its active worker to finish, drains and stops the packaged reader, drains and stops the broker, fences authoritative writers, and suspends holder restart before stopping the holder. Keep the fence through database replacement/restore and verification and use a fresh database incarnation. The [offline admission drill](#offline-restore-admission-drill--2026-12-05) exercises that lock window for configured writers. A reviewed restore procedure still needs native checks of supervisor drain, restart inhibition, shared lock inode across actual mounts and denial of ungated write authority. Restart holder, verify its readiness, start broker and verify the restored committed public state, then start/verify the reader and restore only Dobrovinky admission. Resume the schedule only after its own approval and checks. Preserve backups and evidence. Restrict changes to Dobrovinky routes, services and schedule.

The current broker does not automatically remove an existing stale socket on startup. After an abrupt stop, an operator must first establish that the prior listener is stopped, then verify the exact socket path, type and ownership before removing that one stale entry and restarting; never blindly unlink a path. Test this procedure in a disposable fixture, including wrong owner or mode and replacement, and confirm withdrawal freshness after recovery. See [ADR 0005](../adr/0005-local-publication-read-broker.md#unix-socket-service-identities).

Actual host UID/GID mappings, directory and file modes, canonical paths, inherited ACLs, mount isolation, network/egress confinement, supervision and stop ownership require host-specific authorization and evidence. Offline Linux results do not prove them, production restore, monitoring or scheduler operation. G3 provider access/spending and G4 production activation remain separate approvals; the D-037 preview is a separate synthetic service.

## Offline restore admission drill — 2026-12-05

The [disposable fixture](../../scripts/test/local-restore-admission.sh) uses the
packaged gate and a standalone SQLite fixture prepared with the packaged
migration. The exclusive process checks its inherited FD 9 against the same
root-controlled lock inode at every checkpoint. A separate packaged `migrate`
process returns exactly 75 and `Maintenance lock is busy` before replacement,
with the canonical database missing, after replacement, while the read-only
verification connection is open, and after verification and disposition while
the lock remains held. The same configured command exits 0 after release.

The success case checks SQLite integrity, foreign keys, the expected fresh
incarnation and the installed bytes. The preceding copy retains its inode and
digest. The fault case installs a valid SQLite fixture with the wrong
incarnation, rejects it and restores the preceding inode and bytes under the
same lock. The trial uses a separate database path per case and checks for
unexpected sidecars. It covers configured writer admission. Native supervisor
drain and denial of ungated write authority remain acceptance checks. See the
[generation rehearsal](T-502-local-generation-restore.md) for SQLite, media and
journal recovery evidence.

Run from the repository root with the cached local Linux worker artifacts. The
fixture enters through standard input. The container runs with loopback only
and no host data mounts. Root sets up the lock and disposable directory, then
the checks run as UID/GID `1000:1000` under Node `v22.23.5`.

```sh
sh -n scripts/test/local-restore-admission.sh
docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' \
  dobrovinky-worker:t502-native-hub-local dobrovinky-worker:t502-detached-verification
docker run --rm -i --pull=never --platform linux/arm64 --network none \
  --user root --entrypoint /bin/sh dobrovinky-worker:t502-native-hub-local \
  -c 'cat >/tmp/local-restore-admission.sh && exec /bin/sh /tmp/local-restore-admission.sh' \
  <scripts/test/local-restore-admission.sh
docker run --rm -i --pull=never --platform linux/amd64 --network none \
  --user root -e NODE_OPTIONS=--jitless --entrypoint /bin/sh \
  dobrovinky-worker:t502-detached-verification \
  -c 'cat >/tmp/local-restore-admission.sh && exec /bin/sh /tmp/local-restore-admission.sh' \
  <scripts/test/local-restore-admission.sh
```

The container printed these SHA-256 values for the packaged shell files, which
match `ops/hetzner/maintenance-gate.sh` and `ops/hetzner/worker-entrypoint.sh`
at source checkpoint `07bbfbcf8d042edc710b236e15e69df85b923317`. Both runs
completed with ten exact exit-75 conflicts and two successful post-release
migrations each (`from=12`, `to=12`, zero migrations applied).

| Artifact | SHA-256 |
| --- | --- |
| Native ARM64 diagnostic image | `6ce34a911ac3e103b984d828fb6a4ed57d4b1b5262b2c9f989073ab4126bdd72` |
| Pinned AMD64 worker image | `1cdd8ab270689c70eb2af6145b16ca929568da9d7e446d6c9302dd5a4b771440` |
| Packaged maintenance gate | `b8c32aad0c3670e6a6a698e2f07bd62c709efc2765e5912f5b5ac6bd8f19a3d2` |
| Packaged worker entrypoint | `4ea0637b2f25e8454ffdc85d2ef6a5f305cfcdfa47b8aa6db07fb18a8b2ca614` |
