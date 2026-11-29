# Dobrovinky hub handoff

## Active hub checkpoint · 2026-11-30

The new hub resumed the original checkout at 9dcfb93. T-305 is independently accepted at 98f73eb, review ba35e29. The hub verified 197 unit tests and typecheck. Schema v8 and the feed/refresh interfaces are documented in [the T-305 report](docs/tasks/T-305-report.md). T-306 is underway on the five approved mobile widths. See [the ledger](LEDGER.md) before dispatching work. T-103 remains incomplete and G3/G4 remain pending.

## Original hub transfer · 2026-11-29

Checkpoint verified 2026-11-29 at 23:43 Europe/Prague. The owner authorized a fresh hub chat at this independently accepted checkpoint. All code workers completed and the shared index is free. The new hub takes over after creation; the previous hub stops repository changes and task dispatch. Verify current Git and process state before acting.

## Read first

1. Parent `/Users/evgeniy-mac-home/evg-repoz/AGENTS.md`, project AGENTS.md and workspace `knowledge-base/projects/dobrovinky.md`.
2. SPEC.md, DECISIONS.md and LEDGER.md. Plan Section15 supersedes older contradictions; the v6 brief and adopted v2 plan remain detailed references.
3. Assigned task brief/report and the relevant architecture contracts/runbook. Avoid importing the whole old conversation or dumping large reference JSON.

## Current checkpoint

- Canonical checkout `/Users/evgeniy-mac-home/evg-repoz/dobrovinky`, branch `main`; reuse it. Local author Evgeniy, `3913802+JustFly12@users.noreply.github.com`. Existing remote `dobrovinky` points to the owner's GitHub repository; no push is authorized.
- Mobile prototype and G2 phone review accepted. T-301 persistence, T-302 ingestion, T-303 images and T-304 jokes are independently accepted locally. T-304 implementation/corrections `cf634fc` / `36cf7e9` / `edc5ff1`, final review `50e7b5e`. Hub 175 units/typecheck passed; independent 82 focused tests and 4 security checks passed. Schema is version 7; migrations 1–6 unchanged in final correction.
- No active application worker remains at this handoff. Do not resume or duplicate completed T-304 implementation. Current source adapters hold ambiguous formatting, require current v3 raw-HTML proof, preserve historical/private data and operator controls. Corrected import: 425 observations, 65 byte-identical fitting candidates with 65 current proofs, 358 fit rejections, 2 duplicate observations, 0 editorial approvals/public jokes; all 6 routes remain disabled. Live retrieval and real approved stock are unverified.
- T-304 inputs: rotation core `67ee60b`; fit replay `43c69e2` verified 460/460 original text hashes and 65 unique format passes (Alík 33 / Yin 20 / BestVtip 9 / ČSVD 3). None is a quality-approved production pool. Reports: `docs/tasks/T-304-rotation-report.md`, `T-304-fit-replay.md`; raw cached text stays ignored under `.local/jokes`, `.local/jokes-gap`, `.local/tasks/t304-fit`.
- Next task: T-305 feed/release assembly, then T-306 mobile database-backed integration. Mobile T-306 follows accepted T-206 and backend prerequisites; T-207 remains separate and permission-gated. T-401 depends on T-103 measurement. Read actual ledger dependencies.

## Immediate next-task interfaces

The prepared brief is `.local/tasks/T-305-brief.md`; read relevant release/feed/cache contracts and the actual DB API before dispatch. Image handoff: `lib/images/reuse.ts` and `docs/images/README.md`. Joke handoff: `reader.jokesForPage(bucket, revision, absoluteSlots, expectedVisibility?) -> {state, revision, jokes}`. Undefined revision selects active; explicit null pins absence; numeric revisions must match the bucket's active interval. Pool blocks are precomputed off-request. T-305 owns final feed/cursor assembly; it must preserve visibility snapshots and image/joke window rules. No real API or provider is needed for offline implementation.

## Binding owner decisions

- Mobile widths 360/375/390/412/430 only. Desktop/tablet T-207 requires separate permission.
- No visitor password. No empty ad/house rectangles or reserved gaps; missing content renders nothing. Cards show headline and perex.
- Header/logo/top-right links/slogan/category-chevron changes and whole-site Czech/Russian/English remain deferred backlog. Article original-language toggle is separate.
- Existing jokes verbatim: no generation, rewriting or shortening. Fit and quality approval are separate. No automatic approval of the 65 replay passes.
- G0 and G2 passed. G3 runtime API/key/spend and G4 provisioning/deployment remain pending. No paid calls, provider accounts/credentials, cloud deployment or changes to the unrelated bot. The application must enforce the $10 monthly API cap; provider notifications are insufficient.
- Source terms are informational; do not send permission requests. Inaccessible sources remain unavailable without bypass.

## Coordination and Git

Use named native profiles while available; declared settings are in `.codex/agents/`, effective runtime settings remain unobservable. At most 2 workers; use 1 when ready tasks both need Sol. Fresh task context, original author for fixes, independent scoped reviewer. Adopted plan caps each task at 2 correction retries; do not substitute a skill's larger cap.

Hub alone edits LEDGER. Each worker commits its verified task in a hub-granted exclusive shared-index window. Stage explicit paths, run normal secret/path checks and hook, report SHA. No blanket staging, hook bypass, pushes or unrelated history changes. Parent knowledge maintenance is mandatory; re-read and preserve that note before updating it.

## Sampler and previews

T-103 is incomplete. One hub-owned detached transient collector restarted 2026-11-29 23:04 Prague: recorded supervisor 18377, worker 18378, process group 18377, no retained executor session; metadata `.local/sampling/watch-process.json`, log `watch.log`. Original stop `2026-12-05T15:33:08.797Z`. Prior attached collectors disappeared for unknown reasons; preserve all gaps/partial runs. The current supervisor survived launcher exit and was reparented to PID 1; both identities were checked alive at 23:43 Prague. Report 35 run files through 23:35, 12 gaps over 30 minutes; verify fresh state before relying on it. Verify actual identity before control and never start a duplicate. Generate the report from run files; a live process or elapsed week does not establish coverage. Runbook `docs/sampling/README.md` and continuity report record recovery. No power setting or installed service changed. Portable container is locally tested; remote operation remains unapproved.

Last-known development URL is `http://127.0.0.1:3000/`; phone preview was `http://192.168.1.37:3017/`. Availability is unverified here. Check identity before rebuilding/restarting; read-only browser checks can share the dev server, while builds and shared Next state mutations must be serialized. Next API changes require reading the installed Next guides.
