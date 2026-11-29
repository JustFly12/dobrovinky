# Dobrovinky hub handoff

## Current checkpoint · 2026-11-30 Europe/Prague

Use the existing local checkout on main. The new hub took over at 9dcfb93. T-301 through T-306 are independently accepted locally. The T-305 and T-306 implementers and reviewers have finished. Verify the actual checkout, index and process state before new work.

Read the parent and project AGENTS.md, the workspace knowledge-base project summary, [SPEC.md](SPEC.md), [DECISIONS.md](DECISIONS.md) and [LEDGER.md](LEDGER.md). The original transfer at 9dcfb93 remains in Git. The ledger records earlier task and review evidence.

| Task | Accepted work | Evidence |
|---|---|---|
| T-301 through T-304 | Persistence, ingestion, image verification, verbatim joke ingestion and offline rotation. Six joke routes disabled, 65 fit-proven candidates, zero editorial approvals at their last verification. | [Database guide](docs/database/README.md), [images](docs/images/README.md), [joke review](docs/tasks/T-304-review.md) |
| T-305 | Implementation 7d8daf3, correction 98f73eb, independent acceptance ba35e29. Schema v8. Prague drip scheduling, frozen hourly features, signed snapshot cursors, displayed-image and joke placement, retryable signed refresh events. | [Producer interfaces](docs/tasks/T-305-report.md), [review](docs/tasks/T-305-review.md) |
| T-306 | Implementation 37f528c, correction c7777f0, independent acceptance 93acaf5. Database-backed home, category and article routes, version switching, local manifest media, primary-aware text cache and refresh handler. | [Integration](docs/tasks/T-306-report.md), [review](docs/tasks/T-306-review.md) |

Final T-306 validation included 197 unit tests, typecheck, lint, four repository security tests, 60 mobile browser checks and production HTTP scenarios for 0, 1 and 500 stories. The independent reviewer exercised real writer-produced articles, earlier image projections, withdrawal, restore and cursor scope. Twenty own screenshot baselines were updated for visible illustration labels. All five mobile page dimensions, the reference tests and their negative controls were preserved.

## Local preview

On 2026-11-30 at 00:41 Prague the existing server at http://127.0.0.1:3000/ returned 200 for the 43-story demo home, six-story /kategorie/priroda and /clanek/demo-02. All three returned noindex. The development-only configuration reads the ignored .local/preview-t306/visual.sqlite, with a frozen fixture clock and a separate local cursor key in ignored .env.development.local. Both files are owner-readable/writable. Keep keys, database files and reference captures out of version control. Test servers use independent disposable copies and ports. The earlier LAN preview at port 3017 had no listener on the last check. Local setup instructions are in the [database guide](docs/database/README.md).

## What can proceed next

- T-103 still needs seven consecutive days of measured coverage. At 00:41 Prague the recorded sampler identities matched supervisor 18377 (parent PID 1) and child 18378, both in process group 18377. The report covered 39 run files through 00:38, 616 candidate and 117 benchmark items, with 12 gaps over 30 minutes. A detached process or the calendar deadline alone cannot demonstrate continuity.
- Retain the original stop 2026-12-05T15:33:08.797Z, run files, partial cycles and conditional/backoff state. Before any control operation, read .local/sampling/watch-process.json and check both process identities and any replacement. Keep one collector. [Sampling runbook](docs/sampling/README.md)
- T-401 depends on completed T-103. T-402/T-403 and the end-to-end task follow their ledger prerequisites. Real joke quality approval, live model evaluation, hosted read grants and freshness, provider quotas and deployment remain open.
- G0 and G2 passed. G3 live API credentials/spending and G4 provisioning/deployment await explicit owner approval. The runtime API cap is $10/month. Do not push or change the unrelated bot.
- Mobile widths are 360/375/390/412/430. Desktop work needs explicit permission. Keep anonymous access, robots exclusion, visible article previews and omission of empty ad/joke reservations. Header and whole-site language backlog remains deferred.
- Continue with named native profiles, fresh contexts and independent review. At most two workers, one when both ready tasks require Sol. Preserve the two-correction cap, exclusive explicit-path staging and per-task commits. The hub owns the ledger and workspace knowledge maintenance.
