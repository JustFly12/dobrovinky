# T-103 portable collector — proposal only

This is a research-only metadata sampler, distinct from the G4 production worker. No remote execution is authorized by this document. Fresh host capacity and owner permission are prerequisites; check CPU, RAM, disk (including the ≥8 GiB OS/bot reserve in `docs/architecture/capacity.md`), Docker/Compose, DNS/TLS, permissions and unrelated service identities first. Do not change or stop the other bot. A local arm64 image was built and tested offline on 2026-11-29; see [validation evidence](../../docs/sampling/container-validation.md). Compose orchestration and the actual remote bind mount remain unverified.

The image uses Node 22 and Python 3; it derives minimal `id`, `language`, `feed_url` catalogs from the 22 accepted candidates and one benchmark at build time. No article corpus, images, credentials or API keys are included. It runs as UID/GID 10001, with a read-only root, bounded tmpfs, CPU, memory, processes and logs, and no published ports. Only its private data bind mount is writable. `on-failure:3` retries abnormal exits, but a normal deadline exit is not restarted. A bad deadline fails before network access. No container name is shared with the production worker.

## Window and evidence

Choose the next Prague midnight as the measurement start and the midnight seven calendar days later as the end, accounting for DST. Start the collector before that start; label the prelude excluded. Set `SAMPLING_STOP_AT` to the end in UTC. This computes the two instants without assuming an approval date (run locally with Python 3 timezone data):

```sh
python3 - <<'PY'
from datetime import datetime, timedelta, time, timezone
from zoneinfo import ZoneInfo
z = ZoneInfo('Europe/Prague')
start = datetime.combine(datetime.now(z).date() + timedelta(days=1), time.min, z)
end = datetime.combine(start.date() + timedelta(days=7), time.min, z)
for name, value in [('measurement_start', start), ('SAMPLING_STOP_AT', end)]:
    print(name, value.isoformat(), value.astimezone(timezone.utc).isoformat().replace('+00:00','Z'))
PY
```

Review run timestamps, gaps and statuses, exclude prelude observations when assessing the window, and distinguish publication dates from observation timestamps. Existing report aggregates all saved runs; do not treat its unfiltered totals as the seven-day window. An in-flight request can finish after the deadline; its result is discarded, and no further request is started after the clock check. External clock changes backwards can extend elapsed runtime; host time synchronization must be checked. The current local watch is independent and has not been reloaded or controlled.

## Proposed isolated operations — not executed

After approval, stage only the exact manifest files in `docs/tasks/T-103-portable-report.md` on the operator machine. Verify their SHA-256 values before transfer and on the host. Use a private transfer method approved by the owner; do not copy `.local`, secrets, reference captures, or the whole repository. The following assumes this staged tree is at `/srv/dobrovinky-t103/package`, project name `dobrovinky-t103`, and a separate empty `/srv/dobrovinky-t103/data`. Confirm neither path nor project already exists and inspect all existing containers before creating anything. Recheck free capacity and obtain approval first. Set ownership and restrictive permissions for UID 10001 on the isolated data directory; adapt paths only after reviewing them.

```sh
# PROPOSAL: after identity, capacity and approval checks, from staged package root
mkdir -p /srv/dobrovinky-t103/data
chown 10001:10001 /srv/dobrovinky-t103/data
chmod 700 /srv/dobrovinky-t103/data
cp ops/sampling/env.example /srv/dobrovinky-t103/sampler.env
chmod 600 /srv/dobrovinky-t103/sampler.env
# Edit sampler.env: absolute data path and computed UTC deadline.
docker compose --project-name dobrovinky-t103 --env-file /srv/dobrovinky-t103/sampler.env -f ops/sampling/compose.yaml config
docker compose --project-name dobrovinky-t103 --env-file /srv/dobrovinky-t103/sampler.env -f ops/sampling/compose.yaml up -d --build
docker compose --project-name dobrovinky-t103 --env-file /srv/dobrovinky-t103/sampler.env -f ops/sampling/compose.yaml ps -a
docker compose --project-name dobrovinky-t103 --env-file /srv/dobrovinky-t103/sampler.env -f ops/sampling/compose.yaml logs --tail=100
# After inspecting project/container identity, stop only this project if necessary:
docker compose --project-name dobrovinky-t103 --env-file /srv/dobrovinky-t103/sampler.env -f ops/sampling/compose.yaml stop
# After the writer has stopped, print the complete unfiltered report:
docker compose --project-name dobrovinky-t103 --env-file /srv/dobrovinky-t103/sampler.env -f ops/sampling/compose.yaml run --rm --no-deps sampler node worker/sampling/run.mjs report
# Remove only this project's container/network; retain data and image for review.
docker compose --project-name dobrovinky-t103 --env-file /srv/dobrovinky-t103/sampler.env -f ops/sampling/compose.yaml down
```

For reporting, run the image's report command against the same data only after the writer has stopped; never start a second writer. Preserve state and runs as evidence. Remove the isolated data and image only after explicit evidence-retention review and identity checks. Rollback is the project-specific `stop`/`down` above; it does not touch other projects. The host directory, image and logs remain for inspection.

The base image tag and Debian package repository are not pinned by digest; the input manifest fixes project files, not the resulting image. Record the pulled image digest and installed package versions during any authorized build.
