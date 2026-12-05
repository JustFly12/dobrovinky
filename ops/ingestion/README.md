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

## Local operator status

From the repository root, point the command at an existing migrated SQLite file,
such as a disposable restore copy.

```sh
npm run --silent worker -- ingestion-status --file /path/to/restore-copy.sqlite
```

The command reads one SQLite snapshot and prints JSON. Each recorded job shows
its latest attempt, outcome, last successful completion and recorded retry time.
A null outcome means the latest attempt has no recorded completion. Configured
news and link sources show enablement, poll times, consecutive failures and
the last stored poll reason. A null next poll time means no due time was recorded.
Keep the report in the trusted operator session.

Article counts cover releases during the current Prague day (including releases
later withdrawn) and held or rejected discoveries grouped by reason. The local
budget ledger shows UTC day and month balances in micro-USD. Unknown charges
are included in reserved amounts. Remaining funds reflect the local cap minus
confirmed and reserved amounts. A frozen ledger pauses further usage even when
that arithmetic leaves a positive balance. Job and poll timestamps are UTC.

## Operator activity log

Read the log from a trusted operator session:

```sh
npm run --silent worker -- ingestion-activity --file .local/pilot-20261204/queue.sqlite --limit 200
npm run --silent worker -- ingestion-activity --hosted --since 2026-12-04T00:00:00Z
```

The hosted form uses the existing documented worker database environment.
Both forms read one database transaction. The JSON report includes the
latest recorded events in time order and a bounded snapshot of decisions and
current state whose transition time was not stored. `--since` takes a date
and time with a time zone. `--limit` bounds recorded and snapshot rows
independently, and each set reports when results were truncated. Sources that
only store their latest poll state cannot supply past poll history.

The report includes job and poll activity, item observations and publisher
dates, fetches and extraction, editorial decisions, media operations, releases
and withdrawals. A release supplies the reader slug and a short Czech headline
while the story remains visible. Model purpose, token counts, confirmed cost and
reservation state come from the usage ledger. Count only settled confirmed amounts as
spend. Multiply micro-USD by 0.000001 for dollars. Unknown charges have no
confirmed amount and retain their reservation. Media entries report operations
and byte counts. Their zero OpenAI cost does not estimate provider charges.
Keep this report private. Article bodies, model prompts and outputs and
credentials stay out of it.

## Opening pilot

Prepare approved opening stock before inviting readers. Saved discovery inputs
can go back approximately two weeks and use the same checks as newly arriving
stories. Keep the publisher's publication date on the article. Dobrovinky
orders the feed by its own releases so new approvals can appear as the timer
continues processing both ordinary feeds and uploaded links. Allow time under
the Prague release window and 15-minute pacing to fill the opening feed before
sharing it.

On December 4, local staging selected 76 distinct candidates from 21 verified
feed bodies across all five direct publishers. The publisher dates actually
present span November 23 through December 4. The candidates passed normal feed
prefiltering. The stage evidence remains under `.local/pilot-20261204/` in
`queue.sqlite`, `summary.json` and `candidate-evidence.json`. The digest-named
URL file is ready for the [existing upload inbox](#uploaded-publisher-link-inbox)
once enabled. That file carries URLs only. The local queue preserves the
recorded dates and production extraction obtains the publisher date directly.
The ordinary importer admitted all 76 links in a disposable database, then
counted all 76 as duplicates on replay. SQLite readback matched the inventory
and verified zero model calls and zero releases. The actual opening stock will
consist of the candidates that pass complete extraction, editorial, image,
Czech edition and release checks.

The earlier Sciencemag trial exposed an unnecessary-shortening hold. Both
draft requests now constrain sources of up to 600 body words to full scope.
Sources above 600 words can still use shortened scope. Validation continues
to hold structurally invalid drafts and verify the factual coverage before
release. The separate Sciencemag continuation exercised the full-scope constraint
live and led to a caption-count correction. Existing budget gates affect how
quickly opening stock can be prepared. The earlier model price card required a $0.318432
reservation for one image review under the $0.32 daily cap. Use current
accounting and confirmed coverage before setting an opening date.

### Private Pontevedra trial

The owner marked the Czech edition and the credited Commons lead crop Ready.
Under D-030 the isolated December 5 Prague run verified the exact draft,
publisher original, November 23 publisher date and five crop digests against
the local review evidence. An uploaded-link intake advanced the saved original
to full-text review. The live full-text check passed under Města.

The live image review affirmed safety, relevance, attribution and every crop.
It labeled the 2016 archive photo an actual-subject depiction. The indexed-media
gate requires a contextual illustration, so the item was held before the Czech
factual check. The indexed vision schema now permits contextual illustration or
uncertainty. It tells the model how to classify a qualifying archive photo even
when it shows the story's location and still holds inconsistent or uncertain
output. The new request version preserves the earlier receipt.

The cost ledger settled $0.003261 for full-text review and $0.004663 for image
review, for $0.007924 total on December 4 UTC. No reservations remain outstanding
and no charge is unknown. The private reader contains zero releases from this
run. The ignored `.local/pilot-20261204/pontevedra-review/automated/live/`
directory holds its database, attempt journal, summary and unified activity log.
The activity event times use the isolated reader clock, and the billed UTC day is
recorded separately. Offline tests exercised both private release and factual hold
paths.

### Private Pontevedra continuation

A disposable backup of the held trial reused the confirmed full-text review.
The corrected live model classified the exact archive photo as a contextual
illustration and passed all five crops. The writer stored the credited image
selection and verified rendition digests. The Czech factual check held the
exact approved draft for coverage and caption concerns. Manual comparison
confirmed that some flagged material was already present, including
the taxi driver's mixed reaction and the limits of replication. A separate
private revision added the economic and street-safety results, clarified the
original framing, and tightened two captions. It went through the local
structural checks and awaits owner review and live factual verification.

The continuation spent $0.004725 on the corrected image check and $0.004096
on the factual check, for $0.008821 new and $0.016745 across both trials.
There were zero outstanding reservations, unknown charges and reader releases.
The ignored `.local/pilot-20261204/pontevedra-review/automated/continuation/`
directory contains the unified activity report and database with both trials'
receipts. Count the continuation's combined total once when reconciling bills.

### Private Pontevedra revision check

Under D-033, the owner marked the exact 355-word revision Ready. An isolated
copy of the earlier held database supplied the confirmed full-text review and
verified image. The preflight matched the saved original, draft, review page
and all five crops. Offline exercises covered the pass and hold outcomes.

One live factual request held the draft. It settled $0.005935 against a
$0.076035 worst-case reservation on December 4 UTC, with zero outstanding
reservations, unknown charges or releases. Across all three Pontevedra trials,
$0.022680 settled. Count that total once when reconciling bills. The isolated
evidence lives under `.local/pilot-20261204/pontevedra-review/revised/verification/`.

## Offline SQLite restore rehearsal

Run from the repository root with Node 22.23.3 and the installed development
dependencies. This uses the writer-backed synthetic publication fixture, SQLite's
online backup API, and a separate on-disk recovery journal. All files are created
under one disposable directory and removed on exit.

```sh
node --import tsx --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { publishedFixture } = require('./scripts/test/published-fixture.ts');
const { fixtureTime, offlineMediaOrigin } = require('./scripts/test/mobile-fixture.ts');
const { createMigrator } = require('./lib/db/migrator.ts');
const { createReader } = require('./lib/db/reader.ts');
const { createWriter } = require('./lib/db/writer.ts');
const { appendAttemptJournal, readAttemptJournal } = require('./lib/db/attempt-journal.ts');

const dir = await mkdtemp(join(tmpdir(), 'dobrovinky-restore-'));
const path = name => join(dir, name);
const target = name => ({ kind: 'local', filename: path(name) });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let now = fixtureTime;
const clock = () => now;
const readers = { clock, cursorKey: Buffer.alloc(32, 7) };
const closes = [];
try {
  const migrator = createMigrator(target('source.sqlite'), clock);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const fixture = await publishedFixture(path('source.sqlite'), path('source-media'), clock);
  let snapshotState, cursor, originalDetail, manifest;
  try {
    const kept = await fixture.schedule('restore-kept', 'news-one');
    await fixture.writer.publishReady(fixture.fence, {
      articleId: kept.slug, expectedRevision: 1, policyVersion: 'fixture',
    });
    now += 15 * 60_000;
    const removed = await fixture.schedule('restore-removed', 'news-two');
    await fixture.writer.publishReady(fixture.fence, {
      articleId: removed.slug, expectedRevision: 1, policyVersion: 'fixture',
    });
    manifest = [...kept.manifest, ...removed.manifest];
    const reader = createReader(target('source.sqlite'), readers);
    try {
      snapshotState = await reader.getState();
      cursor = (await reader.readFeed({ limit: 1 })).nextCursor;
      assert.ok(cursor);
      originalDetail = await reader.getArticle(kept.slug);
      assert.equal(originalDetail.czech.language, 'cs');
      assert.equal(originalDetail.original.language, 'en');
      assert.ok(await reader.getArticle(removed.slug));
    } finally { reader.close(); }

    const source = new DatabaseSync(path('source.sqlite'), { readOnly: true });
    try { await backup(source, path('snapshot.sqlite')); } finally { source.close(); }
    await cp(path('source-media'), path('snapshot-media'), { recursive: true });

    const intent = { requestId: 'offline-withdrawal', actor: 'rehearsal',
      targetKind: 'article', targetId: removed.slug, reason: 'post-snapshot fixture' };
    appendAttemptJournal(path('attempts.jsonl'), { kind: 'withdrawal', at: now, intent });
    const receipt = await fixture.writer.withdraw(fixture.fence, intent);
    assert.deepEqual(await fixture.writer.withdraw(fixture.fence, intent), receipt);
    const attempt = { requestId: 'offline-unknown', logicalWorkId: 'fixture', purpose: 'summary',
      model: 'offline', priceVersion: 'fixture', maxInputTokens: 10, maxOutputTokens: 10,
      otherBillableUnits: 0, boundMicroUsd: 99, possibleChargedDays: ['2026-11-29'] };
    await fixture.writer.reserveUsage(fixture.fence, attempt);
    appendAttemptJournal(path('attempts.jsonl'), { kind: 'usage', at: now, attempt });
  } finally { fixture.close(); }

  const snapshotDigest = hash(await readFile(path('snapshot.sqlite')));
  await cp(path('snapshot.sqlite'), path('restored.sqlite'));
  await cp(path('snapshot-media'), path('restored-media'), { recursive: true });
  assert.equal(hash(await readFile(path('restored.sqlite'))), snapshotDigest);
  const objectNames = [...new Set(manifest.map(r => r.digest + '.webp'))].sort();
  assert.deepEqual((await readdir(path('restored-media'))).sort(), objectNames);
  assert.equal(manifest.length, 10);
  for (const { digest, bytes } of manifest) {
    const restored = await readFile(join(path('restored-media'), digest + '.webp'));
    assert.equal(restored.length, bytes);
    assert.equal(hash(restored), digest);
  }

  const writer = createWriter(target('restored.sqlite'), { clock, mediaDeliveryOrigin: offlineMediaOrigin });
  closes.push(() => writer.close());
  const reader = createReader(target('restored.sqlite'), readers);
  closes.push(() => reader.close());
  assert.deepEqual(await reader.getState(), snapshotState);
  assert.ok(await reader.getArticle('restore-removed'));
  const fence = await writer.claim({ job: 'restore-drill', owner: 'rehearsal', dueAt: now, ttlMs: 60_000 });
  assert.ok(fence);
  const [withdrawal, usage] = readAttemptJournal(path('attempts.jsonl'));
  const restored = await writer.beginRestoredIncarnation(fence, {
    withdrawals: [withdrawal.intent], unknownUsage: [{ at: usage.at, attempt: usage.attempt }],
  });
  assert.notEqual(restored.incarnation, snapshotState.incarnation);
  assert.deepEqual(await reader.getArticle('restore-kept'), originalDetail);
  assert.equal(await reader.getArticle('restore-removed'), null);
  assert.deepEqual((await reader.readFeed({})).timeline.map(card => card.slug), ['restore-kept']);
  await assert.rejects(reader.readFeed({ cursor }), { status: 409 });
  const cost = await writer.getCostBalance('2026-11');
  assert.equal(cost.unknown, 99);
  assert.equal(cost.frozen, true);
  assert.equal((await writer.getQuotaBalance('offline')).frozen, true);
  const integrity = new DatabaseSync(path('restored.sqlite'), { readOnly: true });
  try {
    assert.equal(integrity.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(integrity.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(integrity.prepare('SELECT max(version) AS version FROM schema_migration').get().version, 11);
  } finally { integrity.close(); }
  assert.equal(hash(await readFile(path('snapshot.sqlite'))), snapshotDigest);
  console.log(`Schema 11; integrity ok; 0 foreign-key violations; ${objectNames.length} verified objects across 10 renditions.`);
  console.log('2 snapshot stories → 1 restored Czech/English story; old cursor 409; 99 µUSD unknown; model and media admission frozen.');
} finally {
  for (const close of closes.reverse()) close();
  await rm(dir, { recursive: true, force: true });
}
JS
```

On 2026-12-04 the command verified the isolated SQLite snapshot, copied media
and post-snapshot journal replay. The ingestion cycle test also verified that a
failed feed records one failure in the same tick while successful feeds advance
their watermarks. Direct calls to the reader error endpoint returned HTTP 400,
409 and 503 with `noindex` and `no-store` headers.
Nightly fenced export, encrypted backup generations and hosted recovery still
need operational validation. [Operations contract](../../docs/architecture/contracts.md#operations-backup-and-verification)

## Local article withdrawal

Run this command from the trusted operator's OS session. Supply the path to the
existing migrated SQLite database, the article's durable ID, a short reason and
a UUID generated and saved for this specific request.

```sh
npm run --silent worker -- withdraw --file "$database" --article "$article_id" \
  --reason "$reason" --request-id "$request_id"
```

The database must be in a directory owned by the operator. Use mode `0700`
for the ignored `.local/` directory or a private location outside the checkout.
The broker-readable database directory can use mode `0750` with read and search
permissions for its restricted group. The CLI rejects group write access and
any access for others. Keep the resolved path and its ancestors stable and
controlled by trusted accounts or the OS. Untrusted accounts must be unable to
replace or rename any component. The CLI uses the OS username as the actor. It
resolves the database path and writes to the adjacent
`<canonical-database-filename>.withdrawals.jsonl` file. The journal must be owned
by the operator, singly linked and owner-only. The fenced writer removes the
article from public text projections, invalidates the feed's visibility epoch
and stores the committed receipt. The command prints that receipt as JSON.
Existing direct media URLs may still work.

If the command fails or its result is uncertain, retry with the same database,
OS account, UUID, article ID and reason. An interrupted process can leave its
lease active for up to one minute. A pending intent resumes from the journal.
A committed request returns its original receipt and a changed payload for
the same UUID is rejected. Keep the journal with the private backup records.
For an isolated restore, read this journal alongside the model and object
attempt journal. Include withdrawals committed after the snapshot and any
pending intents, including intents recorded before the snapshot. Pass them to
`beginRestoredIncarnation` before admitting readers, as in the
[restore rehearsal](#offline-sqlite-restore-rehearsal).

### Recover an interrupted withdrawal journal write

Ordinary withdrawal and journal reads require complete newline-terminated
records. A crash during a write can leave one unfinished record at the end.
Keep a private copy of that journal before recovery. If your operator record
identifies the last request, repeat its exact command with `--recover-tail`
under the original OS account. The command verifies all complete records and
every surviving byte of the final record before writing its missing suffix.
If the timestamp itself was interrupted, recovery fills in its missing digits.
Even an early tail that contains no UUID or article ID requires the operator
record to establish the exact request. Inspect and reconcile any uncertainty
before using this option.

On an isolated restore, pause writers and inspect the private journal copy from
the repository root. Set `withdrawal_journal_copy` to that copy's path.

```sh
WITHDRAWAL_JOURNAL_COPY="$withdrawal_journal_copy" node --import tsx --input-type=module <<'JS'
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { inspectWithdrawalJournal } = require('./lib/db/attempt-journal.ts');
const result = inspectWithdrawalJournal(process.env.WITHDRAWAL_JOURNAL_COPY);
console.log(JSON.stringify({ verifiedWithdrawals: result.entries.length, tail: result.tail }));
JS
```

In the restore rehearsal, use this result's `entries` to supply the applicable
withdrawal intents to `beginRestoredIncarnation`. A wholly written record with
a verified checksum is included even if its final newline is missing. An
`incomplete` tail leaves the last request unresolved. Replay the earlier
verified intents on the isolated copy and keep it offline until that request is
identified and reconciled. A failed checksum requires reconciliation against
an independently verified journal copy before proceeding. Continue using
`readAttemptJournal` for model and object attempts.

If the original database is unavailable, the final request may refer to an
article created after the surviving snapshot. Repair the detached journal copy
before replay. Preserve the original journal separately. Use an owner-only
regular-file copy in a private directory with trusted ancestors, with writers
stopped. Set `withdrawal_journal_copy` to that detached copy and set the four
`original_*` variables from the exact saved actor, canonical lowercase UUID, article ID and reason. The
normal CLI lowercases UUIDs on entry. Use the spelling in the saved receipt or
journal. Run this from the repository root.

```sh
WITHDRAWAL_RECOVERY_ACTOR="$original_actor" WITHDRAWAL_RECOVERY_UUID="$original_request_id" \
  WITHDRAWAL_RECOVERY_ARTICLE="$original_article_id" WITHDRAWAL_RECOVERY_REASON="$original_reason" \
  WITHDRAWAL_JOURNAL_COPY="$withdrawal_journal_copy" node --import tsx --input-type=module <<'JS'
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { completeWithdrawalJournalTail, inspectWithdrawalJournal, readAttemptJournal } =
  require('./lib/db/attempt-journal.ts');
const { nonempty } = require('./lib/db/store.ts');
const { WITHDRAWAL_JOURNAL_COPY: journal, WITHDRAWAL_RECOVERY_UUID: requestId,
  WITHDRAWAL_RECOVERY_ACTOR: actor, WITHDRAWAL_RECOVERY_ARTICLE: targetId,
  WITHDRAWAL_RECOVERY_REASON: reason } = process.env;
if (!journal || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId ?? '')) {
  throw new Error('Provide the detached copy path and the original withdrawal UUID');
}
const intent = { requestId, actor: nonempty(actor, 'original actor'), targetKind: 'article',
  targetId: nonempty(targetId, 'original article ID'), reason: nonempty(reason, 'original reason', 1024) };
if (!inspectWithdrawalJournal(journal).tail) throw new Error('Expected an unfinished frame on the detached copy');
completeWithdrawalJournalTail(journal, intent);
console.log(JSON.stringify({ verifiedWithdrawals: readAttemptJournal(journal).length }));
JS
```

The helper verifies each complete frame's checksum and compares the surviving
bytes of the final frame against the original request before appending the
missing bytes. Read the repaired copy with `readAttemptJournal` and pass its
applicable intents to `beginRestoredIncarnation` alongside any model and object
replay inputs. Replay records the late withdrawal even if its article is
absent from the snapshot. If the saved request is uncertain or the repair
fails, keep the restored database offline until the incomplete intent is
reconciled.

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

### Authenticated Chrome upload

D-046 adds `POST /dobrovinky/api/intake/reddit-links` on the existing Hetzner HTTPS host. The body must be an uncompressed UTF-8 `application/json` array of 1–200 HTTPS URL strings, each at most 2,048 characters. The request must have a valid content length up to 512 KiB and a bearer token consisting of 64 lowercase hex characters. Method, path including query, media type, authorization, body size, shape and URL syntax are checked before filesystem admission. The receiver applies the publisher URL policy and canonical deduplication to the entire validated batch. Responses identify the number of canonical URLs queued and whether the same batch is already in the inbox. They never echo URLs or credentials.

The receiver has a single filesystem operation for accepted batches. It writes in the private `incoming` directory under a server-derived digest name, with an atomic link from a temporary file. The inbox has a 128-batch admission limit and Nginx rate limits the route per IP. A queued receipt is independent of ingestion, editorial review and publication. The worker's source must be enabled to consume files. The existing SSH intake remains available to operators.

Use these steps for an authorized installation or rebuild of the isolated endpoint:

1. Install a verified Linux x64 Node 22 binary into root-owned `/srv/dobrovinky-intake/runtime/node`. Build the receiver from the reviewed commit using the checkout's locked esbuild and install `reddit-upload-service.cjs` into root-owned `/srv/dobrovinky-intake/package`. Create a dedicated nonlogin `dobrovinky-intake` user and group. Give that user traversal to the inbox's ancestors and read/write/traversal on `incoming` only. Keep the receiver out of the writer, Docker and reader groups. Keep the database and writer configuration outside the receiver's filesystem grants. Before activating the worker, grant its mapped identity queue access and test that it can read and move a receiver-created `0640` file.
2. Generate an independent random 32-byte token, encoded as lowercase hex. Keep the token in operator custody and store its SHA-256 digest (hex of the hash of the token text with no newline) in root-only `/etc/dobrovinky-intake/token-sha256`. Give the browser the token through a trusted channel. Its extension options hold it in Chrome session storage. Restart the receiver service after replacing the digest to revoke the old token.
3. Install `dobrovinky-reddit-intake.socket` and `dobrovinky-reddit-intake.service`. Match the socket user in the template to the actual Nginx worker identity. Verify both units with `systemd-analyze verify`. Include `ops/hetzner/reddit-intake-zone.nginx.conf` in Nginx's `http` context and `ops/hetzner/reddit-intake.nginx.conf` only in the Dobrovinky HTTPS server. Run `nginx -t`, start the socket and reload Nginx.
4. With the worker source disabled and a disposable inbox, verify unauthorized and malformed requests write nothing. Verify one authenticated synthetic submission creates one complete file and an exact retry reports it already queued. Check TLS, Unix socket permissions, the service's filesystem grants, and continued reader access before admitting real submissions.

To roll back, remove the two Nginx includes, validate and reload Nginx, then stop and disable `dobrovinky-reddit-intake.socket` and stop its service. Keep queued files for the operator's retention decision. Installation and the existing daily publication activation are separate operations.

#### D-048 live receiver · 2026-12-05

The host runs the Chrome receiver from `7f2dd468dfd0558a2312302dea301422f069b17a`. The pinned runtime is Node `v22.23.5` from the official `node-v22.23.5-linux-x64.tar.xz`. The archive's SHA-256 is `cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8`. The service runs the `esbuild 0.28.2` bundle with SHA-256 `60c92874fd7c25d5ba9258639c06e8bb3a8c39cd167c17afd6cb2e0033abce9c`. Rebuild without including working-tree files:

```sh
commit=7f2dd468dfd0558a2312302dea301422f069b17a
project_root=$PWD
mkdir -p .local
build_dir=$(mktemp -d "$project_root/.local/reddit-receiver-build.XXXXXXXX")
git archive "$commit" -- lib/ingestion worker/ingestion/reddit-upload.ts worker/ingestion/reddit-upload-service.ts | tar -xf - -C "$build_dir"
(cd "$build_dir" && "$project_root/node_modules/.bin/esbuild" worker/ingestion/reddit-upload-service.ts --bundle --platform=node --target=node22 --format=cjs --outfile=reddit-upload-service.cjs)
shasum -a 256 "$build_dir/reddit-upload-service.cjs"
```

The exact HTTPS location disables inherited Wrapped Basic auth and uses the receiver's bearer check. The reader snippet includes `/etc/nginx/snippets/dobrovinky-reddit-intake.conf` and the rate zone lives at `/etc/nginx/conf.d/dobrovinky-reddit-intake-zone.conf`. The root-only directory `/srv/dobrovinky-intake/rollback` holds the prior reader snippet and the installed Nginx configuration digests. Restore the backup only if no intervening changes would be lost. Otherwise remove the intake include from the current reader snippet and preserve its other contents.

The socket is `0600 www-data:www-data`. The inbox is initially `2770 root:dobrovinky-intake` for queue-only operation. Live verification checked the process's mount namespace, durable write restriction and Unix-only socket family. HTTPS rejected GET (405), unauthenticated POST (401), malformed authenticated JSON (400) and POST to the adjacent path (403). One authenticated synthetic request returned 202 and its retry reported the same batch. The `0640` file matched its digest and was removed. The public reader returned 200, Wrapped retained its Basic challenge, and KinoPub remained running. The worker and scheduler were inactive. Worker identity mapping and an actual Chrome submission remain to be verified when applicable.

## Worker configuration at activation

- Use the dedicated OpenAI project ID and key only in the worker after G3. Independently confirm the provider project, model entitlement, billing period and prices. The production dashboard required sign-in during the November 30 offline verification. The tests made zero paid requests.
- Put the approved price card in `/srv/dobrovinky-ingestion/editorial-config/model-rates.json`. Its `primary` object and optional distinct `stronger` object each contain `model` (exact snapshot reported back by the API), `priceVersion`, `expiresAt` (UTC epoch milliseconds), `contextTokens` (verified maximum), `maxOutputTokens`, `inputMicroUsdPerMillion` and `outputMicroUsdPerMillion`. Rates are integer micro-US dollars per million tokens, with uncached input pricing used conservatively. Only token-priced Responses API models with vision and strict JSON output are eligible. The worker requests default service tier, disables tools and sends each request once. [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- The same read-only directory can hold an owner taste-profile export from `npm run --silent editorial:review -- profile`. Configure `DOBROVINKY_TASTE_PROFILE` to its container path to include only derived tag preferences, counts and directions in screening requests. Treat the export as private.
- Configure a bucket-restricted R2 writer credential, the managed bucket name and the exact approved media delivery origin. Conditional creation uses a signed PUT with `If-None-Match: *` and verifies the single-object checksum. A collision requires a bounded read of identical bytes. Supply a current quota observation for the calendar period `YYYY-MM` using the trusted writer and actual account headroom. New media and releases depend on current quota evidence. [R2 conditional writes](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)
- Install a private journal directory at `/srv/dobrovinky-ingestion/journal`, writable by the mapped container user. Keep configuration read-only, encrypted backups current and credentials out of the web runtime. Verify the journal survives a short-lived container restart.
- Migrate the primary to schema 12 before starting the current worker. Schema 12 records authorization for exactly the media renditions verified at publication. During one-time setup, create the approved categories and subcategories from `app/categories.ts` with `writer.putCategory` under an operator claim (ID and slug use the topic ID). Enable the intended pilot publisher records. When Reddit access and retention have been approved, enabling the separate OAuth source also enables discovery of new publishers from submitted links. The original RSS entry remains disabled. No scheduled cycle grants itself source or category permissions.
- For a local, explicitly configured run, `news-tick --file FILE` uses the migrated SQLite database and `DOBROVINKY_MEDIA_DIRECTORY` for immutable objects. It still uses the configured model and price card. The HTTP regression shown above uses an isolated database, synthetic source content and intercepted network transports.
