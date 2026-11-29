# T-301 independent database review

**Changes requested, 2026-11-29, Europe/Prague.** Four Important findings and one Minor finding. Local migrations, reader isolation and basic transaction boundaries passed. Keep T-301 acceptance open for the four Important findings.

Implementation checkpoint reviewed: `6941cd3c673d8d309282276318ae2965fec0cc32`.

## Critical

None.

## Important

### 1. Conflicting in-flight uploads can receive dispatch authority for the same immutable key

`reserveObject` checks `stored_object` and unresolved deletes. Before the first upload settles, a second PUT or COPY for the same physical key with a different digest or byte count sees no manifest conflict and gets `created: true`. On two real SQLite writer connections, both conflicting reservations succeeded. After the 80-byte attempt became ready, confirming the incompatible 81-byte attempt rejected on a manifest conflict and left that attempt reserved. The conflict is discovered after dispatch would have been authorized. The future uploader needs its own create-only guarantee, and the database should reject incompatible pending metadata before either a PUT or COPY can be dispatched. Preserve the full liability for compatible retries with distinct attempt IDs and for unknown attempts. Add a concurrent same-key test covering both conflicting and identical metadata. [Admission and settlement](../../lib/db/accounting.ts#L268) · [Media contract](../architecture/capacity.md#r2-admission-and-recovery)

### 2. Restore depends on the current source adapter for previously released articles

`rebuildArticleProjections` runs the new-publication gate for every published article. That gate compares the frozen extraction's adapter version with the current source configuration. I published a story under adapter `v1`, updated the enabled source to `v2` using `putSource`, and verified the story still read correctly. Restore of that state threw `Article source, provenance, extraction, or stage changed`. The entire transaction rolled back with the original incarnation. Rebuild surviving releases from their committed publication evidence after replaying withdrawals. Continue verifying the immutable article, extraction, text pair and object manifests, and keep current adapter checks for candidate scheduling and release. Exercise a restore containing both an unaffected historical release from an older adapter and a replayed withdrawal. [Restore](../../lib/db/writer.ts#L124) · [Rebuild](../../lib/db/publication.ts#L441) · [Candidate gate](../../lib/db/publication.ts#L206) · [Restore contract](../architecture/contracts.md#operations-backup-and-verification)

### 3. Preparation can relabel stale translation evidence as current

The translation input carries text and fidelity flags with no identity for the extraction actually translated and evaluated. Preparation supplies the current extraction identity when writing the translation. Release checks that copied identity, so a correctly shaped result for a different extraction can become a published pair. In a local fixture I submitted Czech text tagged with a different extraction digest and an escalation receipt in `unknown` status for unrelated work. Preparation, scheduling and publication succeeded. The stored translation had the new extraction digest and still referred to the unknown receipt. Carry the extraction identity with the evaluated translation, require it to match at preparation, and bind the fidelity evidence to that extraction and the translated payload. When an escalation usage ID is supplied, verify that it is confirmed and belongs to the fidelity work. Add crossed-pair, stale-evidence and unresolved-escalation cases. [Input type](../../lib/db/types.ts#L199) · [Preparation](../../lib/db/publication.ts#L162) · [Release check](../../lib/db/publication.ts#L221) · [Whole-version contract](../architecture/schema.md#transitions-which-must-be-atomic)

### 4. Rendition URLs can pass a signed query into the public projection

`commitImage` accepts any HTTPS rendition URL without userinfo or fragment. The same URL is exposed through `PublicImage`. An offline fixture stored `https://images.example.org/shared.webp` with a synthetic signature query and the public article DTO returned the query unchanged. A temporary signed origin URL can therefore expose its credential and later expire on an immutable published article. Validate the stable public delivery URL or derive it from the verified rendition assignment and configured handler. Reject credential and signed queries in this path. Publisher and attribution links have separate provenance requirements. Add a fixture which rejects the signed rendition before scheduling and accepts a stable public one. [URL validation](../../lib/db/store.ts#L21) · [Rendition write](../../lib/db/publication.ts#L97) · [Public projection](../../lib/db/publication.ts#L301) · [Delivery contract](../architecture/contracts.md#scheduling-network-and-media-boundaries)

## Minor

### 5. Confirmed usage cannot record actual non-token units

Reservation accepts and retains `otherBillableUnits`. The confirmed settlement shape and database row retain only input, cached and output tokens plus money, so the store cannot audit that bound or detect a non-token overrun whose total cost still fits the reservation. Add actual non-token usage when T-402 integrates a modality with these charges. Freeze on a verified overrun, retain unknown liability if the actual units cannot be established, and keep the existing monetary and token checks. [Usage types](../../lib/db/types.ts#L306) · [Settlement](../../lib/db/accounting.ts#L81) · [Usage schema](../../db/migrations/0002_publication.sql#L23) · [Cost contract](../architecture/contracts.md#cost-authorization)

## Verified locally

- Node 22.23.3 ran `npm test` with 81 passing tests across 11 files, including 20 database tests. `npm run typecheck -- --incremental false` passed. `npm run lint` returned zero errors and the existing `<img>` warning at `app/feed.tsx:13`.
- Fresh initialization, v1 upgrade, identical rerun and checksum rejection passed. A disposable independent probe placed an incompatible table late in migration 2. Earlier v2 DDL rolled back and migration history stayed at v1. Local reader DML and DDL were denied with foreign keys enabled. Direct raw private SELECT is possible with local SQLite read-only access. The reader API's queries use public projections only.
- Checked duplicate and foreign-key fixtures, five logical rendition roles and their 20,000/40,000/60,000/100,000/180,000-byte caps, with shared physical keys. The release rollback fixture passed. The fixed public reader DTO omits private ingestion and review fields and internal object keys. The publisher withdrawal case removed both stories discovered through independent link sources, kept the unrelated publisher and invalidated old visibility. Fenced mutation, outbox retry, budget concurrency, UTC-month coverage, unknown liability and equal-counter restore-incarnation cases passed.
- The server-only web entry point uses reader configuration and imports no writer factory, migrator or OpenAI key. Construction-only hosted probes rejected insecure schemes, non-443 ports, URL credentials, query parameters, fragments, extra paths and an empty token. Synthetic tokens did not appear in the returned reader object. Actual hosted grants, denied private SELECT/DML/DDL and immediate primary freshness remain G4 checks.
- The four Important cases were reproduced with disposable local SQLite files. No provider request, real credential, infrastructure change, deployment, preview restart or desktop validation was used.
