# Disposable Hetzner reader package

This is the D-037 synthetic preview package, not the production deployment. Build and verify locally on an exact reviewed commit before any host activation. The image serves the build-time `/dobrovinky` base path; it runs no worker, scheduler or model requests. The pinned base is the linux/amd64 manifest of Node 22 Bookworm slim. Docker may need amd64 emulation on other architectures. The installed Next standalone output requires the separately copied public and static directories.

## Custom domain

The D-053 [public address](https://dobrovinky.xyz/) uses a dedicated Nginx site on the existing host. Reuse the shared ACME webroot at `/var/www/acme` and the pinned Certbot image in the [renewal unit](domain/dobrovinky-cert-renew.service). Validate the DNS apex A address and perform a Certbot `certonly --dry-run --webroot -w /var/www/acme --cert-name dobrovinky.xyz -d dobrovinky.xyz` before the initial real issuance.

Install [the site](domain/dobrovinky.xyz.conf) as `/etc/nginx/sites-available/dobrovinky.xyz` and symlink it from `sites-enabled`. For the original D-053 prefixed setup, install the clean [reader location](preview.nginx.conf) as `/etc/nginx/snippets/dobrovinky-public-reader.conf`. The IP host has its own snippet with the authenticated upload include. Set both IPv4 and IPv6 port 443 listeners in the existing `iichko-wrapped` site to `ssl default_server` before testing and reloading Nginx. This preserves the IP certificate for connections without SNI. The original site copy is at `/var/backups/nginx/dobrovinky-2026-12-06/iichko-wrapped.before-default-443`.

Install the [service](domain/dobrovinky-cert-renew.service) and [timer](domain/dobrovinky-cert-renew.timer) in `/etc/systemd/system`, reload the unit definitions, and enable the timer. Verify renewability with Certbot `renew --dry-run --cert-name dobrovinky.xyz` and inspect the next timer run with `systemctl list-timers dobrovinky-cert-renew.timer`. Check externally with normal certificate validation that the domain and IP serve the reader and that only the IP accepts authenticated upload requests.

To roll back the domain, disable `dobrovinky-cert-renew.timer`, remove `/etc/nginx/sites-enabled/dobrovinky.xyz`, run `nginx -t`, and reload Nginx. The explicit IP default listeners can stay in place. Verify the IP reader, Wrapped authentication and the IP upload route again.

## Root reader and legacy links

D-056 serves the reader at the domain root. Build the public package with `--build-arg DOBROVINKY_PREFIX_PREVIEW=0`. The first root deployment rebuilt `d7c51ab` with two standalone packaging changes. The default build still produces the prefixed package. The root reader runs as `dobrovinky-preview-d037` on loopback port 3219 with `/srv/dobrovinky-preview/fixture-local` mounted read-only. Restart the active container after a coordinated fixture directory swap so Docker opens the new mount.

Install [the legacy redirect snippet](domain/dobrovinky-legacy-paths.conf) in `/etc/nginx/snippets/` and [the IP reader include](domain/dobrovinky-ip-reader.conf) as `/etc/nginx/snippets/dobrovinky-preview.conf`. The IP host includes its existing authenticated upload location separately. The public domain proxies to the root reader and denies internal API routes. Legacy reader URLs temporarily redirect to the corresponding clean domain paths and preserve query strings.

To roll back D-056 while the retained deployment still matches the approved fixture, start `dobrovinky-preview-d053-rollback` on port 3218. Restore `dobrovinky.xyz.before` and `dobrovinky-preview.before` from `/var/backups/nginx/dobrovinky-d056-2026-12-06/` to the domain site and IP reader include. Run `nginx -t`, reload Nginx, and verify both prefixed reader URLs and the IP upload and Wrapped authentication. If the fixture was replaced, verify its compatibility and digest before starting the retained reader. Restore the canonical container name to the running reader after validation.

### Dobrovinky access monitoring

Verified 2026-12-12 at 22:32 Prague. Both public domain listeners write
`/var/log/nginx/dobrovinky-access.log` using the JSON format in the
[site config](domain/dobrovinky.xyz.conf). It records time, protocol, method,
path, status, response body size and request duration. The format omits
client IPs, query strings, cookies, referrers and user agents. The default IP
host stays on its existing log.

On a new installation, create the log as `www-data:adm` with mode 0640
before the first reload. Create it only if absent. The host's Nginx logrotate
rule covers the log with daily rotation and up to 14 retained rotations. For
longer reporting windows, read the current file and its numbered rotations.
Aggregate on the host. For page counts, select successful HTTPS GET requests
on the homepage, article or category routes. Counts include automated
requests and repeat loads.

The site switched to the dedicated log at 21:31:32 UTC. The earlier shared
log omits the requested domain. Successful clean article, category and asset
routes can support an approximate historical baseline. The cutover checks
recorded a domain HTTP redirect, an HTTPS 404, and a successful homepage
HEAD, and confirmed that the default IP host and synthetic query values
stayed out of the dedicated log. Exclude the two domain
`/__dobrovinky_access_check_20261212` probe rows and the HTTPS homepage HEAD
at 21:32:06 UTC from the first report.

To roll back logging, remove the `dobrovinky_access` format and its two
`access_log` directives from the current site config, validate with
`nginx -t` and reload Nginx. The pre-change copy is at
`/var/backups/nginx/dobrovinky-traffic-2026-12-12/dobrovinky.xyz.before`.
Use it only if no intervening site changes need to be retained. Preserve
the traffic files under the existing rotation policy.

### T-208 reader branding release

On 2026-12-06 at 16:21 Prague the owner-authorized D-060 release rebuilt the D-056 source basis with the four branding files from `9234cab`. The image `dobrovinky-root:t208-9234cab` has ID `sha256:6f945c8f43fef38a22df877cac8235661a1571cb91873131a2d2da49dffbde6f`. Docker container `9b8a2c8c23c907121b24accc43dd8df92b66241e9f61ebd238e4dc4a7da5bcb7` took the canonical name. The exact image passed five mobile widths on the 16-story fixture. Trusted HTTPS verified branding, the 16 article routes, 80 WebP digests and the legacy redirect. Check the current container ID before reusing a fixture cutover script.

The D-056 root container `00b17c2f0f3f4b052bef488f33ab4658aff533313315b4ee15ac67459831222a` is retained stopped as `dobrovinky-preview-d056-before-t208`. For an image rollback, verify both container IDs and the active fixture digest and compatibility. Stop and rename the T-208 container, rename the retained D-056 root container to `dobrovinky-preview-d037`, and start it. Verify the clean public root, feed, article and WebP checks again. The fixture and Nginx routing stay in place during this image rollback.

### T-209 mobile homepage release

Verified 2026-12-06 at 16:36 Prague after the owner approved the 390 px captures. The T-209 image `dobrovinky-root:t209-9cd2609` (`sha256:13794755a06ef2b2155e2ebf2b577374df564ab8e5c66300c2a6ad319d376981`) adds the three reader changes from `9cd2609` to the T-208 source basis. Its canonical reader container ID is `d9b2bb64a2933b8764843943204832d5380f7ae44b9f4247af15db45d4334cb7`. It uses the existing loopback port 3219, protected runtime configuration and read-only fixture bind. The exact image passed all five mobile widths, and public HTTPS verified the corrected wordmark, the lead-only preview, 18 article routes and 90 WebP digests. The live fixture SHA-256 at cutover was `ae7f4f5e4122232e3f96c931bb5b1cbb14a2637b8577ce0ea0ffced87d0b20ab`.

The immediately preceding T-208 root container is retained stopped as `dobrovinky-preview-t208-before-t209` with ID `9b8a2c8c23c907121b24accc43dd8df92b66241e9f61ebd238e4dc4a7da5bcb7`. To roll the image back, verify the input fixture and both container IDs, stop and rename the active container, then move the retained T-208 container back to `dobrovinky-preview-d037` and start it. Verify the public feed, article routes and media again. Apply the current container ID to guards for future fixture swaps.

### D-063 joke rotation

On 2026-12-06 the owner authorized the 18 exact Czech originals. Thirteen came from Alík and five from Vtipy.yin.cz. Four already feature Chuck Norris. Alík documents an official embed. Terms for locally storing and displaying the exact shortlist are unverified. Plan O3 and O4 apply to this first-iteration shortlist. Every card links to its source. The eight separately approved Czech Chuck Norris translations remain private pending a supported import and fidelity path. [Alík embed](https://www.alik.cz/v/html) · [Alík joke submissions](https://www.alik.cz/v/pridat) · [Vtipy.yin.cz](https://vtipy.yin.cz/)

The approved 23-story database gained only four public joke tables' rows and a one-step reader revision advance. The private candidate and review rows stayed local. The cutover database SHA-256 was `df6577fca7cff8d37158d80949bd41885f66fbaaca5f07d9df1d94badb596bbb`. The new canonical T-209 reader ID was `5a7a3c9e1d69a17f3d123c757624f9d16c4a036fd4c41eb808c9d8102e757322`. It uses the same image, loopback port and read-only `/srv/dobrovinky-preview/fixture-local` bind. Its protected `reader.env` omits `DOBROVINKY_LOCAL_FIXTURE_TIME` so the application uses the wall clock. The exact candidate passed five mobile widths. Trusted HTTPS verified all 23 story routes, 115 WebP digests and the Bullhead Czech–English switch before and after the change. The anonymous public feed showed the expected attributed pairs after stories 4 and 14 in buckets `2994292` and `2994293`, spanning the 17:50 Prague boundary with four distinct jokes. The existing Wrapped routes and anonymous Chrome intake POST still returned 401.

For subsequent opening swaps, carry `public_joke_pool_state`, `public_joke_pool`, `public_joke_sequence` and `public_joke_bucket` together from the active fixture, or build on an already verified copy containing those rows. Keep revision 1, activation bucket `2994292` and its nine indexed blocks intact. When grafting onto a fixture with empty joke projections, copy those four tables in one foreign-key-checked transaction, in the order listed. Compare the rows in both directions against the active pool, preserve the new story projection and release head, and run integrity and foreign-key checks. Check the current bucket's exact source-linked pair at rows 4 and 14 and all newly verified article and media routes before declaring the next fixture live. Update the container ID guard in older cutover scripts and leave the reader clock on wall time.

For the D-063 rollback, the preceding container `dobrovinky-preview-t209-before-t405` (`d9b2bb64a2933b8764843943204832d5380f7ae44b9f4247af15db45d4334cb7`) is retained stopped. Its exact database SHA-256 is `41b6efe83a90e990c2fa2520cb46fbddd5f0fd2accd8f02137f057de2abc1235` under `/srv/dobrovinky-preview/fixture-twenty-three-before-d063-20261206`. The protected preceding configuration and guarded rollback script are in `/srv/dobrovinky-preview/t405-joke-rotation-stage-20261206`. Use its `remote-control.sh rollback` only while the recorded active container and database still match. Recheck the public reader after restoring the old container, fixture and environment together. Later releases need a rollback scoped to their own verified base.

## Build from a reviewed commit

After both the prefix changes and this package are committed and reviewed, select their exact commit. `git archive` is the build context: ignored local databases, credentials and captures cannot enter it. Inspect the tracked tree and archive before building; a tracked private file would still be included. Do not substitute the working directory for the archive. `docker build` needs access to npm for `npm ci`; no API credentials or model calls are needed.

```sh
commit=<reviewed-commit-sha>
git status --short --branch
git ls-tree -r --name-only "$commit"
git archive --format=tar "$commit" | tar -tf -
git archive --format=tar "$commit" | docker build --platform linux/amd64 -f ops/hetzner/preview.Dockerfile -t dobrovinky-preview:local -
```

Inspect the resulting image and its filesystem for unexpected private artifacts and verify its architecture and nonroot identity before use. The build downloads locked npm dependencies; the base digest pins the image, not the npm registry. Save the commit, image ID, build output and checks as evidence. Do not ship the build context or build-stage layers as the runtime artifact.

## Local isolated fixture and run

Create a fixture within a private parent directory outside the image and repository archive. The generator creates 500 synthetic projections, including a bilingual story, and generated WebPs. It clears the joke projections. It checkpoints SQLite and explicitly sets `journal_mode=DELETE` before closing. A WAL-mode file without its sidecars can fail to open from a read-only mount even after checkpointing. The fixture directory and its media subdirectory grant the container's UID 10001 read and traversal permission, while the parent remains private.

```sh
node --import tsx ops/hetzner/make-preview-fixture.ts /absolute/private-parent/fixture
```

The runtime mounts the fixture read-only and uses a separate bounded temporary cache. Generate an independent disposable cursor secret in the operator's private environment, encoded as at least 32 random bytes in base64url, and remove it after the test. Do not provide refresh, model, provider or worker credentials. The example assumes `fixture` contains `news.sqlite` and a `media` directory, with media manifest origin `https://offline-media.example.org` (confirm the fixture's actual origin before starting). Replace the placeholder path with the private absolute path; don't use a relative bind mount.

```sh
export DOBROVINKY_CURSOR_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"
docker run -d --name dobrovinky-preview --platform linux/amd64 \
  --publish 127.0.0.1:3218:3218 --read-only --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 128 --memory 512m --cpus 1 \
  --tmpfs /tmp:rw,noexec,nosuid,size=32m \
  --tmpfs /app/.next/cache:rw,nosuid,size=64m,uid=10001,gid=10001 \
  --mount type=bind,src=/absolute/private/fixture,dst=/fixture,readonly \
  -e DOBROVINKY_CURSOR_SECRET -e DOBROVINKY_LOCAL_DB=/fixture/news.sqlite \
  -e DOBROVINKY_LOCAL_MEDIA_DIR=/fixture/media \
  -e DOBROVINKY_LOCAL_FIXTURE_TIME=1795953600000 \
  -e DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN=https://offline-media.example.org \
  dobrovinky-preview:local
unset DOBROVINKY_CURSOR_SECRET
```

The container listens on all container interfaces but the host publish is IPv4 loopback only. Confirm port 3218 is free first. Verify effective mounts, identity, architecture and actual denial of fixture writes from the container; test clean restart and SQLite journal mode. Exercise direct and hard-reload navigation, static and media assets, unavailable database, invalid and stale cursors, bilingual switch, noindex headers and all five mobile widths. Check that internal links have exactly one prefix and external attribution remains external. Confirm whether the bounded cache is sufficient under read-only root; adjust only after observing a failure. The refresh route must be denied at ingress, and host-level robots policy and HTTPS routing are separate hub-owned work. Do not assume this package alone supplies those controls.

For rollback, remove only the preview container (`docker rm -f dobrovinky-preview`) after the hub removes and validates its own isolated ingress change; preserve test evidence and the fixture until its retention decision. Do not modify the existing Wrapped site, bot, certificate, other services or scheduler. Production, real content, durable backups and scheduled ingestion require separate operational review and approval.

## Offline local worker artifact

The separate `worker.Dockerfile` packages the trusted local worker and migration CLI, not the preview reader or hosted worker. It pins the same amd64 base and installs the lockfile with scripts disabled. The image runs as the nonroot `node` user. It has no scheduled or default operation: supply an explicit command and `--file FILE` every time. `migrate` selects the migration CLI; other commands select the worker CLI. Mount an operator-controlled writable data directory separately. Configuration, media, rates and journal paths are external runtime inputs; never put credentials or databases into the image or build context. Actual news ticks can contact providers and require the applicable authorization.

Build from a reviewed commit using a minimal `git archive` of the package paths listed in the Dockerfile, plus the worker Dockerfile, its ignore file and the entrypoint script. Inspect the archive for private tracked material. The Dockerfile-specific ignore file is an additional allowlist; legacy Docker builders may not apply it, so do not rely on it to sanitize a full context. An offline build requires the pinned base and npm install layer or a verified dependency cache already available; an uncached `npm ci` requires registry access. Inspect the resulting image and record its digest before any use. For isolated verification use disposable synthetic data and `--network none`, for example `docker run --rm --network none --mount type=bind,src=/absolute/disposable-directory,dst=/data dobrovinky-worker:local migrate --file /data/news.sqlite` followed by `ingestion-status --file /data/news.sqlite`. The mount must be writable by the image's UID. These checks do not authorize deployment, scheduler activation, or provider calls. Broker identity separation, production reader integration and backup recovery require separate verification.

When running with a read-only container filesystem, provide a writable private `/tmp` for the packaged TypeScript loader. The SQLite connection holder and broker use that loader when starting. [Packaged SQLite lifecycle test](../../docs/tasks/T-504-sqlite-idle-sidecars.md#packaged-read-only-anchor)

Before enabling broker-based media, verify the migration provenance of the exact SQLite file and any restore artifact. An interim schema-12 build at `0c8f6dd` did not verify historical delivery bindings during backfill. Exclude an artifact migrated with that build from broker media service until trusted recovery or rebuilding from a known pre-12 database has re-established the grants using the accepted migration code. The running D-037 preview uses its original separate fixture. [Media ADR](../../docs/adr/0006-local-publication-media.md)
