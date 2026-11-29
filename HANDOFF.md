# Dobrovinky hub handoff

Snapshot verified 2026-11-29. This is a resume aid; current Git, SPEC/DECISIONS and LEDGER take precedence over stale status. No hub transfer has occurred.

## Read first

1. Parent `/Users/evgeniy-mac-home/evg-repoz/AGENTS.md`, project AGENTS.md and workspace `knowledge-base/projects/dobrovinky.md`.
2. SPEC.md, DECISIONS.md and LEDGER.md. Plan Section15 supersedes older contradictions; the v6 brief and adopted v2 plan remain detailed references.
3. Assigned task brief/report and the relevant architecture contracts/runbook. Avoid importing the whole old conversation or dumping large reference JSON.

## Current checkpoint

- Canonical checkout `/Users/evgeniy-mac-home/evg-repoz/dobrovinky`, branch `main`; reuse it. Local author Evgeniy, `3913802+JustFly12@users.noreply.github.com`. Existing remote `dobrovinky` points to the owner's GitHub repository; no push is authorized.
- Mobile prototype and G2 phone review accepted. T-301 local persistence, T-302 ingestion and T-303 image pipeline are independently accepted. Latest image implementation/correction `2c51d44` / `7563a47`, final review `ad7609b`. Last accepted code check: 142 units and typecheck passed. Current in-progress changes need fresh validation.
- **Active worker:** `/root/t304_jokes`, native dv_builder, requested Sol medium/effective unobservable. BASE `ad7609b`. Main T-304 is implementing cached collection/dedup, immutable pool/sequence blocks and read-only delivery. It has uncommitted application changes. The current hub still coordinates it: reach a committed/reviewable checkpoint before another hub starts overlapping work. Preserve changes; never reset/clean them.
- T-304 inputs: rotation core `67ee60b`; fit replay `43c69e2` verified 460/460 original text hashes and 65 unique format passes (Alík 33 / Yin 20 / BestVtip 9 / ČSVD 3). None is a quality-approved production pool. Reports: `docs/tasks/T-304-rotation-report.md`, `T-304-fit-replay.md`; raw cached text stays ignored under `.local/jokes`, `.local/jokes-gap`, `.local/tasks/t304-fit`.
- Next after T-304 implementation/review: T-305 feed/release assembly, then T-306 mobile database-backed integration. T-401 depends on T-103 measurement. Read actual ledger dependencies rather than reconstructing them from memory.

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

T-103 is incomplete. One hub-owned detached transient collector restarted 2026-11-29 23:04 Prague: recorded supervisor 18377, worker 18378, process group 18377, no retained executor session; metadata `.local/sampling/watch-process.json`, log `watch.log`. Original stop `2026-12-05T15:33:08.797Z`. Prior attached collectors disappeared for unknown reasons; preserve all gaps/partial runs. The current supervisor survived launcher exit and was reparented to PID 1; verify fresh state before relying on it. Verify actual identity before control and never start a duplicate. Generate the report from run files; a live process or elapsed week does not establish coverage. Runbook `docs/sampling/README.md` and continuity report record recovery. No power setting or installed service changed. Portable container is locally tested; remote operation remains unapproved.

Last-known development URL is `http://127.0.0.1:3000/`; phone preview was `http://192.168.1.37:3017/`. Availability is unverified here. Check identity before rebuilding/restarting; read-only browser checks can share the dev server, while builds and shared Next state mutations must be serialized. Next API changes require reading the installed Next guides.
