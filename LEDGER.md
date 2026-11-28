# Dobrovinky execution ledger

Plan: `Dobrovinky_implementation_plan_v2.md`; baseline: `Dobrovinky_project_brief_v6.md`.
Owner decisions in plan 3.1 override the brief. Hub is the sole ledger writer.

| Task | Deps | Status | Profile | Model (requested → effective) | Thread | Branch / commit | Evidence | Blocker / next action | Updated |
|---|---|---|---|---|---|---|---|---|---|
| T-000 Environment discovery | none | done | See plan | Not invoked / effective unobserved | — | — | docs/environment.md | None | 2026-11-28 |
| T-001 Install agent profiles and limits | T-000 | done | Six prepared profiles; approved explicit routing | Configured; effective unobserved | — | — | Six TOMLs parsed; concurrency 2 | Named invocation replaced by owner-approved fallback | 2026-11-28 |
| T-002 Phase-zero smoke test | T-001 | done | dv_routine / dv_visual via explicit routing | Terra low / Terra high requested → effective unobserved | /root/t002_routine_smoke; /root/t002_visual_smoke | — | docs/phase-zero.md; both results and follow-up verified | Owner confirms both open and in-chat placement acceptable; G0 passed | 2026-11-28 |
| T-003 Repository scaffold | G0 | done | dv_routine via explicit routing | Terra low requested → effective unobserved | /root/t003_scaffold | — | docs/tasks/T-003-report.md; hub lint/typecheck/test/build pass | Clean-copy install/checks and browser test passed | 2026-11-28 |
| T-101 Novinky mobile reference audit | T-003 | running | dv_visual via explicit routing | Terra high requested → effective unobserved | /root/t101_reference_audit | — | docs/tasks/T-101.md | Reference audit; accept cookies per owner | 2026-11-28 |
| T-102 News source selection and extraction feasibility | G0 | running | dv_researcher via explicit routing | Terra medium requested → effective unobserved | /root/t102_sources | — | docs/research/sources.md/json; 15 feeds parsed | Extraction follow-up resumed after temporary hub pause; n=0 until measured | 2026-11-28 |
| T-103 Feed sampling harness and 7-day measurement | T-003, source list from T-102 (start with what is known, add later) | running | dv_routine via explicit routing | Terra low requested → effective unobserved | /root/t103_sampling_harness | — | docs/tasks/T-103-report.md; hub 11 tests/lint/typecheck pass | Seven-day watch active since 2026-11-28 14:46 Prague; stop Dec 5 14:46 | 2026-11-28 |
| T-104 Joke sources and collection approach | G0 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-105 Image feasibility | T-102 draft; first days of T-103 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-106 Architecture decision record and data model | T-000, T-101, T-102, T-104, T-105 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-201 Tokens, page shell, header and navigation | T-101 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-202 Feed cards and sections | T-201 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-203 Joke card and fit calibration | T-202, samples from T-104 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-204 Deterministic joke-fit validator | T-203 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-205 Article page and language switch | T-201 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-206 Visual regression suite | T-202, T-205 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-207 Tablet and desktop pass | T-206 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-301 Schema, migrations and data access | T-106 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-302 Source adapters, scheduler and article extraction | T-301, T-102 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-303 Image pipeline | T-301, T-105 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-304 Joke collection, pool and rotation | T-301, T-204, T-104 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-305 Feed assembly and release scheduling | T-301 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-306 Connect the interface to the database | T-207 (code, not the gate), T-303, T-304, T-305 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-307 Passphrase gate and search-engine exclusion | T-003 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-401 Rubric, schema, prompt and golden set | T-103 complete | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-402 Screening service, budget guard and evaluation harness | T-401, T-302 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-403 Translation and paired versions | T-402 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-404 Model comparison and threshold tuning | T-402, T-403, **G3** | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-405 Joke screening | T-304, G3 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-501 End-to-end and failure tests | T-306, T-403 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-502 Operations | T-501 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-503 Security review | T-502, T-307 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-504 Deployment plan | T-503, T-106 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-505 Deployment and 7-day soak | G4 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |

## Gates

- G0: passed 2026-11-28. Owner confirms both workers open and accepts native in-chat placement in place of left sidebar. Explicit routing fallback approved. Effective model/effort recorded as requested, not observable.
- G2, G3, G4: pending, not reached. No API key use, paid calls, provisioning or deployment.

## Decisions and deviations — 2026-11-28

- User adopted the attached plan as their prompt and supplied the v6 brief during discovery.
- T-000 complete as discovery, with unknowns explicitly retained in `docs/environment.md`; no infrastructure suitability or entitlement inferred.
- Luna is absent from the actual spawn allowlist. T-001 prepares the plan's routine fallback: Terra low. Other profile models are allowlisted; effective execution remains unverified.
- T-001 initially blocked on absent named-profile selector; resolved by owner-approved explicit-routing fallback. Prepared profiles are parsed; runtime named registration remains unobserved. Global configuration unchanged.
- Owner approved explicit native spawn with model/effort and loaded profile instructions (reply “ok”). Named custom profile loading is not claimed. Two read-only workers dispatched: `/root/t002_routine_smoke` (Terra low), `/root/t002_visual_smoke` (Terra high). Luna fallback retained. Effective model settings remain unobserved; owner visibility check requested.
- Plan supplied from Downloads copied unchanged into the project. No application code or Git scaffold created before G0.
- Bootstrap verification passed: plan copy byte-identical; six TOML profiles and concurrency config parsed; all 34 task IDs represented once; knowledge summary indexed and its relative links resolve. Runtime profile loading and G0 remain unverified.
- Smoke test returned two correct read-only results and a successful follow-up in the same routine worker. Owner reports in-chat visibility only; sidebar requirement is unmet. Native-view acceptance and openability question pending. Effective model/effort remain requested, not observable. Evidence: `docs/phase-zero.md`.
- G0 passed: owner answered “Both open, and the in-chat location is acceptable.” Sidebar placement is an accepted difference. T-003 and G0-dependent research may proceed.

## Pre-flight interface scan — 2026-11-28

The supplied plan defines task prose, not fixed file-level code interfaces. Task briefs remain authoritative; concrete module APIs are reserved for T-106. Shared interfaces and constraints reviewed before implementation:

| Producer → consumer | Interface / finding and ruling |
|---|---|
| T-001 → every worker | Named profile selection unavailable; owner approved explicit native routing and profile-instruction loading. Effective settings remain unobservable. |
| T-002 → T-003, T-102, T-104 | G0 passed with owner-approved in-chat placement. |
| T-003 → all code tasks | Existing folder is a new project without Git. Keep selected checkout; scaffold initializes codex/bootstrap if needed. Five required scripts are validation contract. |
| T-102 → T-103 → T-105/T-401 | Source draft can start measurement; complete research samples are not a prerequisite for first polling. Seven real elapsed days remain mandatory; never simulate evidence. |
| T-101 → T-201/T-203/T-204/T-206 | Measurements generate tokens, slot sizes and fit rules. No guessed values accepted as reference measurements. |
| T-104 → T-203/T-304 | Joke samples are existing unmodified source text; fit calibration follows measured geometry. |
| T-106 → T-301–305/T-402 | Architecture/schema interfaces pending research; no premature backend implementation. |
| T-303/T-304/T-305 → T-306 | Images, jokes and feed integrated after independently verified producers. |
| T-207/G2 → T-306 | T-306 needs responsive code, not owner G2 approval; G2 remains visual acceptance. |
| T-401/G3 → T-402–405 | Offline recorded-response implementation may proceed before key use; live evaluation/joke screening await G3. |
| T-307/T-503/T-504/G4 → T-505 | Private gate and security reviewed before deploy. G4 owns account/key/provisioning/job approval. |
| T-207 preview ↔ G4 | Local preview allowed before Vercel exists; do not provision early to obtain phone preview. |
| T-003 review ↔ generic workflow | Adopted plan says no independent review for scaffold; hub reruns required checks. Tasks marked review yes require independent reviewer. |

Each task's scope/acceptance text was inspected for self-conflict: no additional issue found for T-000–003, T-101–106, T-201–207, T-301–307, T-401–405, T-501–505. Task dependency status is the table above; module signatures are not invented before T-106.
- Reference audit consent decision: owner authorizes accepting cookies in the temporary Novinky reference-audit profile. Applies only to that audit; no account sign-in.
- T-003 accepted: hub independently reran lint, typecheck, Vitest 1/1 and production build successfully; worker Playwright 1/1 passed. Git on codex/bootstrap. A clean temporary copy installed from lockfile offline and passed lint/typecheck/Vitest. No independent review required by task. ESLint 9 support warning retained.
- T-102 partial returned 22 ranked feeds, 15 raw parsed feeds, zero extractor samples; not done. Checker robots-delay/redirect mistakes documented; future sampler must enforce path/UA and redirect target rules. T-103 may consume draft per plan.
- T-101 reference audit and T-103 metadata harness dispatched in disjoint paths, at most two active workers.
- T-103 initial data verified: one run, 508 distinct metadata items, 310 with feed image URLs (not usable-image proof), 18 successful feeds. Seven-day duration outstanding. Hub identified cycle-start vs per-source completion timing conflict; implementer resumed for a fake-clock regression before long-running watch.
- T-102 follow-up temporarily paused by hub to keep at most two active workers during sampler fix; no new article requests or extractor samples. Its draft remains partial, not accepted.
- T-103 timing regression RED→GREEN verified: old interval skips [0,22,0], corrected [0,0,0]. Poll cycle waits 15 minutes after completion; start-to-start includes request duration. Hub reran lint/typecheck and all 11 tests, passed. Python 3 stdlib is accepted temporary research-harness dependency, not a production pipeline decision.
- T-103 local metadata watch launched 2026-11-28 14:46:53 Europe/Prague with 7-day automatic stop 2026-12-05 14:46:53. Executor session 89524; supervisor PID 2909, worker PID 2910 (verify live identity before control). Process metadata/log in ignored .local/sampling. No launchd/system service or production worker installed; machine sleep/process death can create gaps.
- T-102 extraction follow-up resumed; pause was hub scheduling, not a research failure.
