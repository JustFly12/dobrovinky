# Disposable Hetzner reader package

This is the D-037 synthetic preview package, not the production deployment. Build and verify locally on an exact reviewed commit before any host activation. The image serves the build-time `/dobrovinky` base path; it runs no worker, scheduler or model requests. The pinned base is the linux/amd64 manifest of Node 22 Bookworm slim. Docker may need amd64 emulation on other architectures. The installed Next standalone output requires the separately copied public and static directories.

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

Create a new private directory outside the image and repository archive. Populate it with *only* disposable generated content; never point this preview at a real database or media directory. `makeMobileFixture` supports `bulk` and generates 500 synthetic Czech rows and owned media. A separate synthetic bilingual case is required for language-switch acceptance. Before mounting, close the writer and checkpoint SQLite; verify no uncheckpointed WAL remains. The reader UID/GID is 10001:10001, so arrange read and directory traversal permissions for that identity without granting write access. Keep the fixture directory private from other host users.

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
  -e DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN=https://offline-media.example.org \
  dobrovinky-preview:local
unset DOBROVINKY_CURSOR_SECRET
```

The container listens on all container interfaces but the host publish is IPv4 loopback only. Confirm port 3218 is free first. Verify effective mounts, identity, architecture and actual denial of fixture writes from the container; test clean restart and SQLite journal mode. Exercise direct and hard-reload navigation, static and media assets, unavailable database, invalid and stale cursors, bilingual switch, noindex headers and all five mobile widths. Check that internal links have exactly one prefix and external attribution remains external. Confirm whether the bounded cache is sufficient under read-only root; adjust only after observing a failure. The refresh route must be denied at ingress, and host-level robots policy and HTTPS routing are separate hub-owned work. Do not assume this package alone supplies those controls.

For rollback, remove only the preview container (`docker rm -f dobrovinky-preview`) after the hub removes and validates its own isolated ingress change; preserve test evidence and the fixture until its retention decision. Do not modify the existing Wrapped site, bot, certificate, other services or scheduler. Production, real content, durable backups and scheduled ingestion require separate operational review and approval.
