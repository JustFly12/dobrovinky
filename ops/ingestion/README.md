# Scheduled news collection and publication

The prepared host timer starts `node --import tsx worker/index.mjs news-tick --hosted` every 15 minutes. A typical new story advances over several slots. The worker screens its summary, fetches the complete publisher original, screens the full text, checks the image and crops, writes the Czech headline, lead and reading edition, checks its accuracy against the full original and schedules the approved article. The existing release worker applies the Prague publication window and spacing. The public reader loads the released headline, perex, full story, attribution and original directly from its database. Owner calibration imports stay on the workstation.

The Reddit connection reads new r/UpliftingNews submissions through an approved application-only OAuth app. Each eligible outbound link identifies the publisher independently of its own feed. Five pilots have specialized extractors. For other publishers the worker requests the submitted article over HTTPS, checks access and canonical identity, and reads visible, bounded article text. It holds ambiguous, gated and incomplete pages. Image acquisition for a new domain uses the same publisher origin and checks the exact asset. A publisher can be disabled or withdrawn through the existing operator controls.

The ordinary interactive browser opened the subreddit during the retrospective. The worker's automated robots check denied the public HTML listing. Live Reddit approval and credentials, deletion reconciliation, provider verification and G4 deployment remain outstanding. The optional uploaded publisher links source accepts JSON files directly and requests only the linked publisher pages. [Reddit acquisition](../../docs/tasks/T-302-reddit-acquisition.md)

The ingestion, editorial and release jobs have independent durable claims. Repeated slots coalesce, and a missed slot resumes from the database. The monthly application limit is $10, and the daily limit is $0.32. Every model request reserves its maximum charge before dispatch. The worker writes a private journal and checks the billing window again before sending. A confirmed model result is stored with its receipt for replay. An interrupted or unverified charge retains the reservation. The project price card must cover input, image and output tokens including reasoning for the exact model snapshot. Expired pricing pauses inference. [Cost contract](../../docs/architecture/contracts.md#cost-authorization)

When restoring an older backup, replay the publisher hostname from the withdrawal receipt along with its operator-assigned publisher ID. A legacy withdrawal containing only a custom ID needs its historical hostname if the publisher row is absent from the backup. Reconcile such entries before resuming the Reddit timer.

## Run with direct publisher feeds

From the checkout, initialize a separate local database and poll the five direct feeds once:

```sh
npm run db:init-direct-news -- --file .local/news/news.sqlite
npm run worker -- ingestion-tick --file .local/news/news.sqlite
```

The initializer creates the reader's categories and enables Sciencemag.cz, MIT News, Upworthy, Reasons to be Cheerful and The Optimist Daily. Both Reddit routes start disabled. It creates a new database atomically and refuses an existing path. On later runs use the existing file directly. The ingestion command can collect and prefilter RSS entries without Reddit or model credentials. Each source’s poll result and screening queue are stored in SQLite.

With the approved model project, current price card, private journal and media configuration described below, run `npm run worker -- news-tick --file .local/news/news.sqlite` each quarter-hour. Set a current measured quota window in that database before processing images. For a local reader pointed at this database, set `DOBROVINKY_LOCAL_MEDIA_DIR` to the worker’s media directory **including its bucket subdirectory** and set `DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN` to its identical HTTPS media origin. Keep the writer credentials out of the reader. A full-text editorial pass allows a Czech edition with a fresh perex. Long stories are condensed. Foreign stories retain a switch to the complete publisher original. [Direct source verification](../../docs/tasks/T-302-direct-live-sample.md)

## Configure the private OpenAI project

1. Open [OpenAI project settings](https://platform.openai.com/settings/organization/projects) and select the dedicated Dobrovinky project. In **Limits**, set the monthly budget to **$10**, enable **Enforce a hard limit** where offered, and save. Spend alerts send notifications. Provider enforcement can lag slightly. The worker separately reserves each request’s maximum charge against its own daily and monthly limits. [OpenAI project settings guide](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)
2. Under that project’s **API Keys**, create a project key with permission to write to the Responses API. Copy the project ID from the same project. On this Mac the private file is `.local/direct-news-launch/openai.env`, mode 0600. Set `DOBROVINKY_OPENAI_PROJECT_ID` and `DOBROVINKY_OPENAI_API_KEY` there. Keep this file outside the web app, Git and chat.
3. D-021 covers the initial private evaluation of the selected story and D-022 covers its revised rerun. Leave the regular batch worker stopped for that run. Use the same SQLite cost ledger and the verified model price card for the evaluation. A held story can still be read and rated privately.

The local one-story command reads the owner-selected manifest and its saved publisher page. Its free preflight verifies the canonical publisher URL, current queue digest, image captions, price card and preferences from the owner's actual ratings. From the project root:

```sh
node --env-file=.local/direct-news-launch/openai.env --import tsx scripts/editorial/review-one.ts --check
```

For the authorized evaluation, omit `--check`. The worker uses the same local cost ledger for summary and full screening and, on a pass, Czech editing and a factual check. A summary flagged only for insufficient context can reach the full-text decision. It saves the private result under `.local/direct-news-launch`. The queued article and the public release schedule stay separate from this private rating workflow.

## Offline validation

From the repository root, with Docker Compose 2.30 or later and installed development dependencies:

```sh
DOBROVINKY_INGESTION_ENV_FILE="$PWD/ops/ingestion/writer-config.example" \
  docker compose --env-file /dev/null -f ops/ingestion/compose.yaml config --quiet
npm test -- tests/worker.test.ts tests/ingestion tests/db tests/editorial
DOBROVINKY_NEWS_HTTP_TEST=1 npm test -- tests/editorial/news-e2e.test.ts tests/editorial/direct-news-e2e.test.ts
```

The Compose check parses the deployment template with blank writer fields. The CLI test intercepts the hosted HTTP transport and the cycle tests use recorded and synthetic fixture responses. Local `ingestion-tick --file FILE`, `ingestion-tick` with `DOBROVINKY_LOCAL_DB`, and `ingestion-seed --file FILE` remain available. Hosted mode rejects `--file` and the seed command.

## G4 provisioning and activation

These are deployment steps for the future G4 window. The templates are checked in for review.

1. Prepare `/srv/dobrovinky-ingestion/package` from the reviewed checkout. Use a dedicated `dobrovinky-ingestion` system identity and a rootless Docker daemon serving only this project. Configure its private socket at `/srv/dobrovinky-ingestion/docker/docker.sock` and its data paths in the project's isolated directory. The dedicated account needs access to its own daemon socket and no membership in the system Docker group. Ensure the private runtime directory and package are protected against writes by other service identities. If choosing another private socket path, update all three literal paths in the service together. Verify the daemon starts across reboots, resource limits work on that host, and the isolated network permits DNS and public HTTPS while denying access to unrelated services and private or link-local targets.
2. With the timer inactive, use the separate hosted schema-authority credential and `createMigrator({ kind: "hosted", primaryUrl, token }).migrate()` once from the trusted operator environment with the tracked migrations available. Verify the schema version and hosted write-session foreign keys. Close that connection. From a separate trusted operator session with configuration-write authority, use `createWriter({ kind: "hosted", primaryUrl, token })` and `seedSources(writer)` to register the baseline disabled entries. For direct RSS collection, enable the reviewed pilot IDs you intend to poll. For each selected entry in `lib/ingestion/sources.ts`, pass its publisher to `writer.putPublisher` and its source to `writer.putSource` with `enabled: true` and a config revision above the stored one. Revision 2 follows revision 1 on a fresh baseline. Review existing settings and withdrawals before either operation on a non-empty database. Close the operator writer.
3. Install `writer-config.example` as `/srv/dobrovinky-ingestion/writer.env`, owned by the dedicated identity with mode 0600. Set the writer primary URL and its dedicated runtime token, then supply the worker-only configuration below. Use unquoted values. Verify that the runtime token supports the ingestion transactions and has no schema authority. Keep it out of the web runtime, builds, shell command arguments and version control. The worker exits on invalid settings without falling back to SQLite. Avoid printing the resolved Compose config or container environment with real settings.
4. As the dedicated identity and from the package directory, validate the Compose config and build the image on its literal socket. The package lock fixes JavaScript dependencies and the Dockerfile-specific allowlist limits the build context to source and lockfiles. Record the base image digest and the built image identity for the deployed version. Verify the exact tagged image runs as a non-root identity with the limits in the template. The host timer never builds or pulls an image.

   ```sh
   docker --host unix:///srv/dobrovinky-ingestion/docker/docker.sock compose --env-file /dev/null -f ops/ingestion/compose.yaml config --quiet
   docker --host unix:///srv/dobrovinky-ingestion/docker/docker.sock compose --env-file /dev/null -f ops/ingestion/compose.yaml build ingestion
   ```

5. After live-run approval, install the units under `/etc/systemd/system`. Verify them with `systemd-analyze verify` and evaluate the calendar with `systemd-analyze calendar '*-*-* *:00,15,30,45:10 UTC'`. Run `systemctl daemon-reload` and run the service once with the timer still inactive. Inspect the sanitized result counts with `journalctl -u dobrovinky-ingestion.service` and confirm the matching durable job receipt and source poll or hold outcomes against the primary. Then use `systemctl enable --now dobrovinky-ingestion.timer` and check its next run with `systemctl list-timers dobrovinky-ingestion.timer`.

For recovery, disable and stop only `dobrovinky-ingestion.timer` and stop `dobrovinky-ingestion.service` if active. The service targets only its own container at stop. Before any retry, confirm it exited on the dedicated socket and inspect the durable job, source backoff and article attempt records. Leave hosted state intact. The next eligible tick respects existing durable records, and a consumed article fetch requires explicit re-evaluation.

## Uploaded publisher link inbox

The uploaded link source is disabled by default. After G4, enable `uploadedLinkSource` through the same trusted configuration procedure as the pilot sources. Create `uploaded-links/incoming` under the mounted private journal directory, with write access for the mapped container user. Set `DOBROVINKY_UPLOADED_LINK_INBOX=/journal/uploaded-links` in the worker environment. The existing journal bind mount gives the worker access to that inbox.

The trusted operator transfers the Mac outbox's `publisher-links-<sha256>.json` file into `incoming` over SSH. Transfer under a temporary `.part` name and rename to the final name once the transfer finishes. The SHA-256 in the name covers the complete file bytes. The Mac outbox groups links into files of up to 200 URLs. The worker accepts up to four files per tick, with a 2,500,000-byte limit per file. Check the worker result's `uploads` counts and the private `processed` and `rejected` folders.

The worker checks the digest and JSON shape before admission. It keeps the first entry for a canonical URL across uploads and feed polls. Each new destination goes through the publisher gateway and full editorial workflow. Once admitted, the link follows the usual article and origin controls. A processing or archive error leaves the batch available for retry. Keep inbox data private and apply the existing worker data retention and backup procedures. [Saved-page and transfer evidence](../../docs/tasks/T-302-reddit-acquisition.md#extract-publisher-links-from-a-saved-page)

## Worker configuration at activation

- Use the dedicated OpenAI project ID and key only in the worker after G3. Independently confirm the provider project, model entitlement, billing period and prices. The production dashboard required sign-in during the November 30 offline verification. The tests made zero paid requests.
- Put the approved price card in `/srv/dobrovinky-ingestion/editorial-config/model-rates.json`. Its `primary` object and optional distinct `stronger` object each contain `model` (exact snapshot reported back by the API), `priceVersion`, `expiresAt` (UTC epoch milliseconds), `contextTokens` (verified maximum), `maxOutputTokens`, `inputMicroUsdPerMillion` and `outputMicroUsdPerMillion`. Rates are integer micro-US dollars per million tokens, with uncached input pricing used conservatively. Only token-priced Responses API models with vision and strict JSON output are eligible. The worker requests default service tier, disables tools and sends each request once. [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- The same read-only directory can hold an owner taste-profile export from `npm run --silent editorial:review -- profile`. Configure `DOBROVINKY_TASTE_PROFILE` to its container path to include only derived tag preferences, counts and directions in screening requests. Treat the export as private.
- Configure a bucket-restricted R2 writer credential, the managed bucket name and the exact approved media delivery origin. Conditional creation uses a signed PUT with `If-None-Match: *` and verifies the single-object checksum. A collision requires a bounded read of identical bytes. Supply a current quota observation for the calendar period `YYYY-MM` using the trusted writer and actual account headroom. New media and releases depend on current quota evidence. [R2 conditional writes](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)
- Install a private journal directory at `/srv/dobrovinky-ingestion/journal`, writable by the mapped container user. Keep configuration read-only, encrypted backups current and credentials out of the web runtime. Verify the journal survives a short-lived container restart.
- Migrate the primary to schema 11 before starting. During one-time setup, create the approved categories and subcategories from `app/categories.ts` with `writer.putCategory` under an operator claim (ID and slug use the topic ID). Enable the intended pilot publisher records. When Reddit access and retention have been approved, enabling the separate OAuth source also enables discovery of new publishers from submitted links. The original RSS entry remains disabled. No scheduled cycle grants itself source or category permissions.
- For a local, explicitly configured run, `news-tick --file FILE` uses the migrated SQLite database and `DOBROVINKY_MEDIA_DIRECTORY` for immutable objects. It still uses the configured model and price card. The HTTP regression shown above uses an isolated database, synthetic source content and intercepted network transports.
