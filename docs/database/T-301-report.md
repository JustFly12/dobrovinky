# T-301 implementation report

Verified 2026-11-29, Europe/Prague, on Node 22.23.3. Author validation is complete. Independent review is pending.

## Changes

- [Migration 1](../../db/migrations/0001_discovery.sql) establishes discovery configuration, normalization identities, clusters and conditional polling. [Migration 2](../../db/migrations/0002_publication.sql) adds publication, operations and public projections. The explicit migrator enforces ordered checksums and foreign key integrity.
- [Store contract](README.md) covers the SQLite and pinned libSQL HTTP transports, separate role factories, and typed worker and reader operations. The Next.js server-only entry point takes only reader configuration.
- Publication commits article state, sequence, shared immutable media use, visibility projection and outbox atomically. Tests cover native Czech and whole foreign pairs, private/held data visibility, keyset scope and rollback if projection fails.
- Discovery and preparation enforce fenced state and digest bindings. Unique item aliases and a durable one-attempt extraction fetch receipt survive retries. Publisher withdrawal spans independent link sources while preserving unrelated publishers.
- Accounting keeps unknown dispatch liabilities charged. Restore replay accepts trusted post-snapshot withdrawal and unknown attempt inputs, rebuilds article projections, rotates incarnation and freezes ordinary provider admission. A separate owner-only fsynced journal helper supports worker dispatch and operator intent integration.

## Evidence

| Check | Result |
|---|---|
| `npm test` | 81 passed across 11 files, including 20 database tests |
| `npm run typecheck -- --incremental false` | Passed |
| `npm run lint` | Zero errors, one existing `no-img-element` warning in `app/feed.tsx:13` |
| `git diff --check` | Passed |
| Local DB CLI on a disposable file | Applied 0→1, 1→2, then verified 2→2 with zero new migrations |
| Local database boundaries | Temporary SQLite files, private API and role constraints, foreign key and uniqueness failures, local reader DML and DDL denial, confirmed and unknown reservations, stale balance/fence denial and restore identity changes |

The accounting fixtures exercise concurrent reservations from two writer connections, a reservation spanning November and December UTC windows, repeated settlement, a confirmed cost above its bound, fresh/stale quota observations, a distinct projected live limit, unknown PUT retention and restore replay. The withdrawal fixture releases three articles through two link sources and removes only the disabled publisher's two projections. The restore identity fixture uses equal numeric counters across distinct incarnations.

## Handoff

Hosted G4 still needs the deployed token's positive/negative grant tests and immediate freshness proof on the selected primary. T-303/T-402/T-502 integrate pre-dispatch journal writes, provider receipts, inventory and post-restore admission. The local SQLite runtime reports its experimental warning on Node 22.23.3.

## Independent review corrections

Verified 2026-11-29, Europe/Prague, on Node 22.23.3. The [first independent review](T-301-review.md) identified four important findings and one minor finding. The correction is ready for scoped re-review.

- A serialized quota reservation checks every unresolved PUT/COPY for the physical key before returning dispatch authority. Compatible attempts retain their independent worst-case liabilities.
- Restore verifies a historical release and its pinned evidence independently of the current source adapter. Candidate scheduling still requires the current adapter. The regression fixture also replays a withdrawal and confirms held content remains private.
- Foreign preparation and release check exact extraction ID/digest, full review ID and evaluated translation digest. A supplied escalation receipt must be confirmed for purpose `fidelity` and bind the same digest. Tests reject crossed and edited evidence, an unknown receipt, and unrelated usage.
- Rendition delivery is pinned to the trusted HTTPS handler origin and the digest/role path. Migration 3 scrubs pre-existing unverified public rendition URLs, invalidates older reader identities, and preserves private evidence for controlled recertification.
- Confirmed usage stores actual non-token units. Missing units keep liability unknown. A verified unit overrun freezes further admissions even when actual money remains below the reservation.

All 90 unit tests passed, including 29 database tests. Typecheck and `git diff --check` passed. Lint reported zero errors and the existing `app/feed.tsx:13` warning. The disposable CLI confirmed 0→2, 2→3, and idempotent 3→3. The migrations already committed in the initial checkpoint retain their original checksums.
