# Dobrovinky database

## Local commands

Run from the project directory with Node 22.23.3 or a supported newer Node with `node:sqlite`.

```sh
npm run db:migrate
npm run db:migrate -- --file /private/tmp/dobrovinky-fixture.sqlite --to 1
npm run db:migrate -- --file /private/tmp/dobrovinky-fixture.sqlite
npm test -- tests/db
```

The default file is the ignored `.local/db/dobrovinky.sqlite`. The CLI and the Next.js server reader honor `DOBROVINKY_LOCAL_DB`. Only the explicit migrator creates and updates schema. Migration 1 establishes discovery and sources. Migration 2 adds operational ledgers, editorial records, accounting, public projections, and the first publication incarnation. The migration table holds the ordered filename, SHA-256 of its exact SQL bytes, and application time. Preserve applied files and append a new numbered migration for subsequent schema changes.

## Imports

| Role | Import | Connection and authority |
|---|---|---|
| Reader | `lib/db/reader.ts` → `createReader(target)` | Fixed public projection queries. On disk the file is opened in SQLite read-only mode with `query_only`. Direct private SELECTs remain possible for processes with OS access to the file. |
| Next.js server | `lib/db/web-reader.ts` → `openWebReader()` | Server-only entry point for T-306. Reads only the database reader environment. Run in the Node runtime. |
| Trusted worker | `lib/db/writer.ts` → `createWriter(target, { clock })` | Private transactional ports. The caller supplies its target and credentials at its own entry point. Release controls, operator actions, and paid attempt ledgers live here. |
| Migrator | `lib/db/migrator.ts` → `createMigrator(target).migrate(to?)` | Explicit schema operation with separate schema authority. |
| Recovery journal | `lib/db/attempt-journal.ts` | Append and read owner-only fsynced attempt/intent records on the trusted worker, independently of the database file and snapshots. |

Use `{ kind: "local", filename }` for an offline fixture. The pinned hosted HTTP transport accepts `{ kind: "hosted", primaryUrl, token }` for each independently configured role. The URL identifies the configured TLS libSQL primary. The adapter uses explicit read and write transaction modes. Writer/migrator SQL rejects sessions that do not report foreign keys enabled. G4 must demonstrate the actual deployed table grants and immediate primary freshness before setting `DOBROVINKY_HOSTED_READER_VERIFIED=1`. The positive SELECT grants cover `public_state`, `public_article`, `public_category`, `public_category_member`, `public_feature`, `public_change`, `public_joke_pool_state`, and `public_joke_pool`. The hosted token effective grants, private SELECT denial, DML/DDL denial, and production latency require a hosted verification. [Pinned SDK transactions](https://tursodatabase.github.io/libsql-client-ts/types/TransactionMode.html)

Every connection has `close()`. Await its active work before closing. Operations use bound parameters and throw `DbError` on a state conflict or invalid input. The implementation uses UTC epoch milliseconds, except UTC cost period strings (`YYYY-MM-DD`, `YYYY-MM`) and a joke bucket index (`floor(at / 600000)`).

## Downstream ports

- **T-302 discovery.** Seed disabled `putSource` and `putPublisher` records first. Advance their config revisions to enable a tested route. Read `listDueSources`, `getPollState`, `findRecentClusters`, and `listStageItems`. Write `commitPoll` with an expected success watermark and the completed snapshot or a classified failure. `upsertItem` also supports a single idempotent insert for an already-normalized discovery. Inputs identify the final publisher separately from the discovering source. Canonical URL and external ID are stable identities. Caller-supplied aliases are scoped to the source. Exact cluster canonical URL and optional digest deduplicate across sources. The adapter supplies fuzzy-cluster decisions after comparing relevant evidence.
- **T-302 extraction.** Pass the current `SourceItemState` to `reserveArticleFetch` following the summary verdict. Only `created: true` authorizes a GET. Finish with `finishArticleFetch`, then bind the extraction to the returned attempt ID and body SHA. An ambiguous attempt holds the item and is never automatically reissued. `computeExtractionDigest` serializes the ordered editorial fields consistently. `commitStage` requires the exact item ID, current stage, revision and input digest. `getCurrentExtraction` returns the current clean snapshot for later stages. Normalizing URLs, clustering heuristics, network safety, content extraction, and provider retries are caller work.
- **T-303 media.** Record a fresh bounded period via `observeQuota`. Use `reserveObject` and `settleObject` with unique IDs per dispatch, including retries. A `created: false` result never authorizes a request. Include the candidate's distinct prepared keys and sizes in `prospectiveLive` on each PUT/COPY. This checks the 7 GB live sublimit before dispatch and the physical cap separately. `commitImage` records image metadata, each verified manifest assignment, and a digest-bound editorial review. Shared physical keys reference the same verified bytes. Expose image history to selection via `recentImageUses` and `projectedLiveBytes`. Preserve an unknown PUT, COPY or DELETE until conclusive evidence arrives. A definitive failed PUT/COPY confirms absence of a chargeable new physical object. A DELETE reported confirmed or absent means the key has been proven absent.
- **T-304 jokes.** `putJoke` stores unchanged text and provenance with exact/canonical deduplication. `reviewJoke` supplies the versioned editorial assessment. `listApprovedJokes` feeds the placement policy and `createJokePool` persists its proposed immutable revision/order/checkpoint at a bucket boundary. The reader's `getJokePool` finds the effective revision for a bucket or a pinned revision. Source-off removes affected public memberships immediately. Discovery, near-match thresholds, sequence calculation and layout remain in T-304.
- **T-305 release.** `prepareArticle` stores approved evidence and both versions together or a native Czech original alone. It returns a held record. `holdArticle`, `schedule`, `listDue`, `publishReady`, and `featureHour` handle the persistence transitions. The policy caller supplies the current version, article CAS revision, and any additional taste cap window. It chooses Prague scheduling and feature order. The writer rechecks current evidence, eligible source/publisher, category, whole text, verified renditions, media balance, cooldown and published neighbors, then commits release, sequence, image use, projection, and outbox together. Retries of a committed release return its existing receipt.
- **T-306 reader.** `getArticle`, `getCategory`, `listCategories`, `scanCards`, `getFeatures`, `getJokePool`, `getState`, `getChange`. The reader has no arbitrary SQL or writer method. Read operations are consistent within each database snapshot. Use the current incarnation and visibility epoch in all cache/cursor identity checks and compare the revision across separate reads for an assembled response. `scanCards` handles an optional category ancestor, pinned head, exclusive `before`, visibility expectation, and at most 500 rows at a time. The caller owns signed cursors, scanned-key traversal, cross-page image filtering, refresh signing, and HTTP behavior. A stale incarnation or epoch throws status 409. Acknowledgement/retry bookkeeping uses trusted writer ports `listRefresh` and `finishRefresh`.
- **T-402 accounting.** `reserveUsage` atomically encumbers the bounded integer micro-USD estimate in the day and month for every possible UTC charged day. Supply one request ID per network attempt. Dispatch only a newly created ordinary reservation. `settleUsage` is idempotent for an identical settlement. `unknown` retains the full bound and `confirmed` records a verifiable charged day and actual usage. A charge outside the reservation amount or charged periods, or above the recorded input/output token bounds, freezes further admission and preserves the observed liability. The model adapter owns pricing, the dispatch protocol, and verified receipts.
- **Trusted operations.** `withdraw` takes an article, source, or publisher intent and returns an idempotent durable receipt. Source/publisher switches block queued and future work and remove matching published projections without affecting independent publishers. `claim`, `heartbeat`, and `finishClaim` persist ownership, due slots and fencing tokens. Replacement or expiry invalidates earlier authority. `beginRestoredIncarnation` runs only on an isolated verified target after old mutation authority is stopped. Replay trusted withdrawal intents and journal-only unknown attempts through `RestoreInputs` and assign a fresh cryptographic incarnation. It rebuilds article projections, invalidates old fences and public refresh events, and freezes regular R2/inference admission. The T-502/G4 coordinator owns inspection, provider reconciliation, reinstating admission and routing readers to the new primary.

## Media roles

| Role | Maximum decimal bytes | Intended crop |
|---|---:|---|
| `thumb` | 20,000 | Compact story thumbnail |
| `portrait` | 40,000 | Square source for portrait treatment |
| `small-wide` | 60,000 | Small wide story image |
| `card-wide` | 100,000 | Wide home story card |
| `article-lead` | 180,000 | Wide article lead |

Each role is mandatory, with immutable recipe version, dimensions, WebP media type, digest and byte count. T-303 supplies recipe dimensions and crop validation. The writer validates exact manifest/object equality and enforces per-role byte ceilings. The same physical key can be assigned to multiple logical renditions.

## Attempt journal

The trusted worker should fsync the intent for every dispatch before touching the model or object provider. First reserve in SQLite. If and only if the call is new, `appendAttemptJournal` to a separate private journal and then dispatch. A failed append consumes the reservation conservatively and prevents dispatch. The operator writes withdrawal intents to the journal before calling `withdraw`. Record the original reservation UTC instant, ID and bounded metadata. Keep database credentials, provider credentials, article data and prompts out of the journal.

Read the journal while the original writer is fenced and drained. Reconcile post-snapshot entries through `RestoreInputs` by original IDs, treating dispatch as unknown until provider evidence resolves it. Restore requires the object attempt's historical period metadata on the copy. Unresolved attempts are retained through period changes. File protection, journal rotation/encryption, snapshot transfer, external provider confirmation and re-opening production are operational work for T-502/G4.
