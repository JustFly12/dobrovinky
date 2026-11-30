# Scheduled article ingestion

The host timer runs one short-lived worker container every 15 minutes. Its command is `node --import tsx worker/index.mjs ingestion-tick --hosted`. The timer is aligned to UTC quarter-hours at second 10. After downtime it can run one catch-up activation. The database supplies the durable job lease, heartbeat, slot fence, per-source due times and request evidence. A second tick for an already completed slot or while another worker holds its lease exits with `coalesced`.

The same tick polls enabled pilot feeds and acquires whole originals for queued items with a persisted passing summary review. The fetch gateway verifies robots, publisher and origin scope before dispatch. It stores a durable attempt before the article request. Partial and failed originals are held. An interrupted attempt is reconciled as uncertain and held without another article GET. Unsupported queued publisher and discovery routes are held without an article request. The retired Reddit RSS entry stays disabled. The separate OAuth route is seeded disabled and requires approved Reddit access and the deletion procedure before activation. Discovery, screening, extraction, translation and release are separate stages. New discoveries await the T-402 screening producer before this tick can fetch their originals. [Reddit acquisition](../../docs/tasks/T-302-reddit-acquisition.md)

## Offline validation

From the repository root, with Docker Compose 2.30 or later and installed development dependencies:

```sh
DOBROVINKY_INGESTION_ENV_FILE="$PWD/ops/ingestion/writer-config.example" \
  docker compose --env-file /dev/null -f ops/ingestion/compose.yaml config --quiet
npm test -- tests/worker.test.ts tests/ingestion tests/db
```

The Compose check parses the deployment template with blank writer fields. The CLI test intercepts the hosted HTTP transport and the cycle tests use recorded and synthetic fixture responses. Local `ingestion-tick --file FILE`, `ingestion-tick` with `DOBROVINKY_LOCAL_DB`, and `ingestion-seed --file FILE` remain available. Hosted mode rejects `--file` and the seed command.

## G4 provisioning and activation

These are deployment steps for the approved G4 window. The templates are checked in for review.

1. Prepare `/srv/dobrovinky-ingestion/package` from the reviewed checkout. Use a dedicated `dobrovinky-ingestion` system identity and a rootless Docker daemon serving only this project. Configure its private socket at `/srv/dobrovinky-ingestion/docker/docker.sock` and its data paths in the project's isolated directory. The dedicated account needs access to its own daemon socket and no membership in the system Docker group. Ensure the private runtime directory and package are protected against writes by other service identities. If choosing another private socket path, update all three literal paths in the service together. Verify the daemon starts across reboots, resource limits work on that host, and the isolated network permits DNS and public HTTPS while denying access to unrelated services and private or link-local targets.
2. With the timer inactive, use the separate hosted schema-authority credential and `createMigrator({ kind: "hosted", primaryUrl, token }).migrate()` once from the trusted operator environment with the tracked migrations available. Verify the schema version and hosted write-session foreign keys. Close that connection. From a separate trusted operator session with configuration-write authority, use `createWriter({ kind: "hosted", primaryUrl, token })` and `seedSources(writer)` to register the baseline disabled entries. Enable only the reviewed pilot IDs. For each selected entry in `lib/ingestion/sources.ts`, pass its publisher to `writer.putPublisher` and its source to `writer.putSource` with `enabled: true` and a config revision above the stored one. Revision 2 follows revision 1 on a fresh baseline. Review existing settings and withdrawals before either operation on a non-empty database. Close the operator writer.
3. Install `writer-config.example` as `/srv/dobrovinky-ingestion/writer.env`, owned by the dedicated identity with mode 0600. Set only `DOBROVINKY_WRITER_PRIMARY_URL` (the `libsql://` or `https://` TLS primary origin) and `DOBROVINKY_WRITER_TOKEN` (the dedicated runtime token). Use unquoted values. Verify that the runtime token supports the ingestion transactions and has no schema authority. Keep it out of the web runtime, builds, shell command arguments and version control. The worker exits on invalid settings without falling back to SQLite. Avoid printing the resolved Compose config or container environment with real settings.
4. As the dedicated identity and from the package directory, validate the Compose config and build the image on its literal socket. The package lock fixes JavaScript dependencies and the Dockerfile-specific allowlist limits the build context to source and lockfiles. Record the base image digest and the built image identity for the deployed version. Verify the exact tagged image runs as a non-root identity with the limits in the template. The host timer never builds or pulls an image.

   ```sh
   docker --host unix:///srv/dobrovinky-ingestion/docker/docker.sock compose --env-file /dev/null -f ops/ingestion/compose.yaml config --quiet
   docker --host unix:///srv/dobrovinky-ingestion/docker/docker.sock compose --env-file /dev/null -f ops/ingestion/compose.yaml build ingestion
   ```

5. After live-run approval, install the units under `/etc/systemd/system`. Verify them with `systemd-analyze verify` and evaluate the calendar with `systemd-analyze calendar '*-*-* *:00,15,30,45:10 UTC'`. Run `systemctl daemon-reload` and run the service once with the timer still inactive. Inspect the sanitized result counts with `journalctl -u dobrovinky-ingestion.service` and confirm the matching durable job receipt and source poll or hold outcomes against the primary. Then use `systemctl enable --now dobrovinky-ingestion.timer` and check its next run with `systemctl list-timers dobrovinky-ingestion.timer`.

For recovery, disable and stop only `dobrovinky-ingestion.timer` and stop `dobrovinky-ingestion.service` if active. The service targets only its own container at stop. Before any retry, confirm it exited on the dedicated socket and inspect the durable job, source backoff and article attempt records. Leave hosted state intact. The next eligible tick respects existing durable records, and a consumed article fetch requires explicit re-evaluation.
