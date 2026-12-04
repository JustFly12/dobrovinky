# T-501 Recorded Day Capture Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record direct publisher polling for 14 hours and replay its evidenced inputs through the local Dobrovinky worker and mobile reader. The December 3–4 recording satisfies the duration set by [D-024](../../../DECISIONS.md).

**Architecture:** Run a foreground, one-shot recorder with the existing ingestion gateway and a new private archive per run. Each slot is immutable and binds conditional requests, observed outcomes and capped bytes. Replay against disposable SQLite and media with an injected clock, deny-by-default transport and clearly identified offline editorial stand-ins.

**Tech Stack:** Node 22, TypeScript, SQLite, Vitest and existing mobile Chromium checks.

**Spec:** [T-501 acceptance](../../../Dobrovinky_implementation_plan_v2.md#phase-5--integration-operations-and-deployment) and [recording evidence contract](../../tasks/T-501-offline-replay.md#archive-readiness-check-2026-12-03).

## Global Constraints

- Use only the five configured direct publisher feeds and their approved article and image scopes. Retain gateway DNS, TLS, redirects, robots policy, response limits and pacing. The retired T-103 sampler stays stopped.
- Use 56 quarter-hour slots for the 14-hour window, with UTC observation time and an explicit missed-slot outcome. Use the actual elapsed window as evidence. Do not retry to fill elapsed gaps or substitute later assets for same-window evidence. Record the publisher cohort in a private directory under `.local/`. Cap the archive at 256 MiB and retain an incomplete prefix if the cap or a local I/O error prevents completion.
- Use offline adjudicated editorial responses and keep those distinct from observed transport results. Neither the recorder nor replay gets model or hosted credentials, runs the production timer, changes the live database, or exposes captured files in Git.

## Review Focus

- A sleep or long poll across slot boundaries records the missed slot without a burst of catch-up requests. Task 1.
- A conditional `304` is usable only with a previous matching captured body. Task 1.
- A malformed article, absent image or denied host results in a recorded hold. Task 2.
- An archive with declared bytes, hashes or URLs that differ from what replay receives is rejected. Task 3.
- The replay transport never falls through to the internet, including on an absent asset. Task 3.

### Task 1: Record feed observations

**Files:** `scripts/test/recorded-day.ts`, `scripts/test/run-recorded-day.ts`, and `tests/editorial/t501-recorded-day.test.ts`.

**Interfaces:** Export `recordFeedDay(options: RecordFeedDayOptions): Promise<FeedDayManifest>` with a start timestamp, slot count, new destination and injected clock and `SafeFetch`. The CLI uses the five existing `pilots`, `createSafeFetch({ backoffHttpFailures: true })` and a real clock. Each slot has a planned UTC time, actual start and finish when observed, and a feed record per pilot with requested conditional validators, returned status and validators, body hash or prior-body hash for `304`, or a sanitized failure or missed reason. Response metadata is allowlisted.

- [x] Add failing tests for a 200 then 304, invalid 304 without captured baseline, exclusive destination, the archive cap, and a clock advancing across a slot. Check `expect(second.priorBodySha256).toBe(first.bodySha256)` and assert that no fetch is issued for the elapsed slot. A partial manifest must never be treated as a finished day.
- [x] Run `npm test -- tests/editorial/t501-recorded-day.test.ts` and observe the expected failures.
- [x] Implement the target-limited recorder. Reuse `pollValidators` for canonical ETags and dates. Store successful bodies by SHA-256 inside the new archive and verify a matching body on reuse. Write each slot atomically. Preserve an interrupted prefix and require an explicit final manifest before accepting a complete day.
- [x] Rerun the focused test and check `npm run typecheck`.

### Task 2: Capture a bounded publisher cohort

**Files:** `scripts/test/recorded-day.ts` and `tests/editorial/t501-recorded-day.test.ts`.

**Interfaces:** Extend the manifest with cohort entries keyed by the exact source slot and canonical candidate URL. Record actual article and image timestamps, final URLs, HTTP outcomes, MIME, byte size and digest. Keep robots decisions in the trusted gateway and distinguish recorded gateway holds from test-injected faults.

- [x] Add failing tests with an approved publisher article and credited first lead, a candidate with incomplete text, and a denied image. Assert that the lead URL and image digest match the extracted credit and the response. Assert that incomplete article extraction issues no image request.
- [x] Run the focused tests and observe the expected failures.
- [x] Predeclare a small cohort under the category prefilter. Take the first complete Czech original and first complete foreign original encountered, with observed holds kept in the archive and no more than six article attempts in the window. Follow `articleFetchScope`, `extractArticle`, `publisherCandidates` and `imageFetchScope` for each attempt. Keep the first credited eligible lead and record a hold when none can be verified. Preserve the observed outcome when no eligible cohort is available.
- [x] Rerun the focused test and typecheck.

### Task 3: Replay and verify the recorded window

**Files:** `tests/editorial/t501-offline-replay.test.ts`, `tests/editorial/fixtures/t501-window.ts`, `tests/editorial/t501-window-playback.test.ts`, and `docs/tasks/T-501-offline-replay.md`.

**Interfaces:** Consume the completed capture manifest and approved digest-bound offline editorial responses. Use the existing injected worker transport, clock, reader fixtures and disposable SQLite and media. Use synthetic robots and failure routes only when explicitly identified in replay evidence and retain the recorded source outcome for each slot.

- [x] Add failing tests for a changed byte stream, a missing archive entry and an unexpected network request. Assert that playback fails closed before dispatching an unmatched request.
- [x] Run the focused tests and observe the expected failures.
- [x] Implement the manifest reader and replay. Feed the original slot schedule and responses into the worker, apply offline editorial fixtures to the exact input digests, and retain actual holds. The captured cohort produced zero releases. The six faults and five mobile widths passed on the separate simulation's two releases.
- [x] Run focused tests, the complete replay command in the T-501 report, lint, typecheck and repository secret/path checks. Record the actual coverage, holds and test result. Use the hub’s staging window for the relevant task paths. [Verified result](../../tasks/T-501-offline-replay.md#verified-14-hour-replay-2026-12-04)
