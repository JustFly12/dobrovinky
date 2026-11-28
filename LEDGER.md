# Dobrovinky execution ledger

Plan: `Dobrovinky_implementation_plan_v2.md`; baseline: `Dobrovinky_project_brief_v6.md`.
Owner decisions in plan 3.1 override the brief. Hub is the sole ledger writer.

| Task | Deps | Status | Profile | Model (requested → effective) | Thread | Branch / commit | Evidence | Blocker / next action | Updated |
|---|---|---|---|---|---|---|---|---|---|
| T-000 Environment discovery | none | done | See plan | Not invoked / effective unobserved | — | — | docs/environment.md | None | 2026-11-28 |
| T-001 Install agent profiles and limits | T-000 | done | Six prepared profiles; approved explicit routing | Configured; effective unobserved | — | — | Six TOMLs parsed; concurrency 2 | Named invocation replaced by owner-approved fallback | 2026-11-28 |
| T-002 Phase-zero smoke test | T-001 | done | dv_routine / dv_visual via explicit routing | Terra low / Terra high requested → effective unobserved | /root/t002_routine_smoke; /root/t002_visual_smoke | — | docs/phase-zero.md; both results and follow-up verified | Owner confirms both open and in-chat placement acceptable; G0 passed | 2026-11-28 |
| T-003 Repository scaffold | G0 | done | dv_routine via explicit routing | Terra low requested → effective unobserved | /root/t003_scaffold | — | docs/tasks/T-003-report.md; hub lint/typecheck/test/build pass | Clean-copy install/checks and browser test passed | 2026-11-28 |
| T-101 Novinky mobile reference audit | T-003 | done | dv_reviewer (T-101 fallback) | Sol high requested → effective unobserved | /root/t101_close_gaps; /root/t101_independent_review | — | docs/reference; .local/reviews/T-101-review.md | Independent final re-review passed; four Important addressed, two Minor deferred | 2026-11-28 |
| T-102 News source selection and extraction feasibility | G0 | ready | dv_builder (T-102 fallback) | Sol medium requested → effective unobserved | /root/t102_close_gaps | — | docs/research/sources.md/json; 140 cached HTML/extracted pages | Fallback read initial evidence; paused by hub until reference Sol finishes | 2026-11-28 |
| T-103 Feed sampling harness and 7-day measurement | T-003, source list from T-102 (start with what is known, add later) | running | dv_routine via explicit routing | Terra low requested → effective unobserved | /root/t103_sampling_harness | — | docs/tasks/T-103-report.md; hub 11 tests/lint/typecheck pass | Seven-day watch active since 2026-11-28 14:46 Prague; stop Dec 5 14:46 | 2026-11-28 |
| T-104 Joke sources and collection approach | G0 | review | dv_researcher via explicit routing | Terra medium requested → effective unobserved | /root/t104_joke_sources | — | docs/research/jokes.md/json; 174 metadata records | Partial sample: Alik 144, Yin24, Best5, CSVD1; fixtures and expanded sampling outstanding | 2026-11-28 |
| T-105 Image feasibility | T-102 draft; first days of T-103 | review | dv_researcher via explicit routing | Terra medium requested → effective unobserved | /root/t105_image_feasibility | — | docs/research/images.md/json; decoded13+fallback4 | Author done preliminary:11publisher+3fallback,1held/15; independent review queued | 2026-11-28 |
| T-106 Architecture decision record and data model | T-000, T-101, T-102, T-104, T-105 | todo | See plan | Not invoked / effective unobserved | — | — | — | Wait for dependencies and gates | 2026-11-28 |
| T-201 Tokens, page shell, header and navigation | T-101 | running | dv_visual via explicit routing | Terra high requested → effective unobserved | /root/t201_shell_tokens | — | docs/tasks/T-201.md; accepted reference | Measured shell/header/menu/footer/fonts; main placeholder retained | 2026-11-28 |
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
| T-307 Passphrase gate and search-engine exclusion | T-003 | review | dv_routine via explicit routing | Terra low requested → effective unobserved | /root/t307_access_gate; /root/t307_security_review | codex/bootstrap; BASE60bc0ed | Hub14tests+5E2E+lint/typecheck/build pass; scoped package | Independent security review; Next normalization/optimizer config gaps confirmed | 2026-11-28 |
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
- Local checkpoint 60bc0ed saved verified bootstrap and sampler (no push/deploy). Reference/source research excluded pending acceptance.
- T-101 first pass partial: resized390 session leaves stale ad widths and used mobile identity for desktop widths. Follow-up 1 requires fresh loads per width, menu measurements, desktop identity and complete inventory/ad table. No UI geometry accepted yet.

## Additional interface findings — 2026-11-28

| Tasks | Conflict / ruling |
|---|---|
| T-102/T-103 → T-302 | Preferred Reddit RSS is unavailable: official October 8 changelog ends RSS November 13 and new API requests October 31. Preserve preference and unavailability evidence; continue already-permitted publisher-feed backups. No workaround or assumed API key route. |
| T-106/T-303 ↔ T-307/T-503 | Plan 4.1 direct image-store URLs can conflict with 3.2 gating every image route. Ruling: final architecture must use private storage plus authenticated delivery (or equivalent that preserves the gate), not unprotected publisher-image copies. Resolve concrete provider design in T-106. Cost if wrong: exposed image URLs and rework. |
| T-402 ↔ O8/G3 | Owner's $10 cap is binding; do not assume provider project budget is an enforced cutoff. Verify official budget semantics before G3; application must reserve/enforce monthly spend alongside daily throttles if provider settings do not. Cost if wrong: overspend. |

- Ruling: source snapshot timestamps and metadata are research evidence only; current 508 entries and ~61% feed-image metadata do not establish 40–60 suitable daily stories or usable image coverage. Real measurement and extraction remain mandatory.
- Ruling: T-102 paragraph-only probe did not retain HTML, so boilerplate contamination cannot establish source extraction feasibility. Permit one additional ordinary audit request per selected article only where needed to validate a corrected readability extractor, preferring fresh URLs and retaining HTML under ignored research scratch thereafter. This narrow discovery exception to the one-fetch ingestion recommendation avoids declaring sources unusable from a flawed probe; all robots, delays and access restrictions remain binding. Cost if wrong: extra polite HTTP requests and research time; no paid calls or publication.
- Integration hygiene: lint correctly exposed temporary research CommonJS scripts under .local as outside the application coding rules (four no-require-imports errors). Added .local/** and reference-captures/** to ESLint global ignores, matching their existing Git exclusion. This does not relax lint rules for application/worker code. Validation: rerun lint after exclusion.
- Integration lint exclusion validated: lint passes after excluding ignored research/reference scratch; typecheck and 11/11 tests remain green. No application rule relaxation.
- T-106 interface issue to resolve: T-502 web withdrawal control needs a trusted state-changing path, while T-503 says the site holds no write credential and the worker is outbound-only. Architecture must specify a scoped command/administration path (or document a justified recommendation change) rather than silently giving the read-only web client a general database write token. Resolve in ADR and security review before G4.
- Usage interruption: T-102 worker errored on quota; owner stated limits reset and explicitly asked to continue. Resumed same researcher from persisted data, no paid credits/API use.
- T-101 fallback: two Terra passes returned partial. Second/final retry assigned to dv_reviewer/Sol high as task fallback to close finite screenshot-inventory gaps, distinguishing dynamic-ad/font-tuning limits from acceptance requirements. Prior captures retained; no broad audit restart. Independent review remains required before done.
- Resume check: collector log confirms successful scheduled cycle at 2026-11-28 15:01:53 Europe/Prague; no claim of seven-day coverage.
- T-102 proper extractor data now has 140 distinct cached pages (13 sources10, GNN8, Vedavyzkum2), but quality/lead-candidate comparisons not finalized. Fallback dv_builder/Sol medium prepared to assess cached evidence. Hub paused it immediately to honor one-Sol-at-a-time recommendation; this is scheduling, not failed acceptance retry.
- T-104 dispatched to Terra medium for five-source joke feasibility and sample metadata in disjoint paths while reference Sol closes gaps. Tracked reports avoid bulk copyrighted joke reproduction; no generated/rewritten jokes.
- T-104 partial: six sites assessed;174 text-free metadata records. Provisional <=220/no-break passes49/144 Alik,8/24 Yin,3/5 Best,0/1 CSVD; no quality or actual-fit approval. OnlyAlik reached100 samples; other counts too small for site-wide estimate. Official Alik /v/html embed documentation verified and corrects planner finding; no permission request or API call.
- T-307 dispatched to routine Terra low while reference Sol remains active; separate app/auth scope. Fake test credentials only, no production gate disabling or secrets. Independent security-focused review required.
- T-101 final fallback author reports ready with 22 visual checklist rows, 1190 named fields and 88 mobile ad placements; independent dv_reviewer/Sol high now checks actual JSON and source screenshots before acceptance.
- T-307 author complete; hub independently reran lint/typecheck,14 unit tests,4 browser tests and production build successfully. Native test output includes host NO_COLOR/FORCE_COLOR warning; no test failures. Security review still pending. No real gate secrets supplied.
- T-104 follow-up supersedes old sample parser counts:308 metadata records (Alik 144/50 provisional pass,Best 114/13,Yin 38/12,CSVD 12/0),44 convenience quality checks,4 unchanged small source-linked fixtures with per-page quote limits/hash matches. Yin/CSVD below100 target; no approved pool/final fit claim. Review pending.
- Timing deviation: T-105 starts provisionally from first-day T-103 data and cached publisher pages rather than waiting multiple days; measured coverage will state actual observed period and uncertainty, and no 7-day claim. This brings image design risks forward without relaxing publication/quality requirements; final acceptance still requires concrete counts and coverage.
- T-101 independent review: no Critical, four Important, two Minor. Hub verified wrong 111x20 cartoon frame boxes, null ticker labels, desktop takeovers and centered article outer variants against actual JSON. All 88 final mobile rows reconcile. No acceptance claim yet.
- Ruling: broad T-101 measurement retries are exhausted; the scoped review correction will use only existing saved measurements and screenshots, with no new reference requests or full audit restart. This is final-package integration/review correction, not a further measurement attempt. If existing evidence cannot close an Important item, mark blocked and report instead of refetching. Cost if wrong: conservative pixel-derived bounds may need later recalibration; no product requirement is waived. Two scoped review-correction rounds maximum under the plan cap.
- T-101 Minor findings deferred: stale inventory residual-limits paragraph and unreproducible 1190-field headline count; do not use that count as acceptance evidence. Border unknowns remain explicit.
- T-101 scoped review correction round1/2 sent to final implementer: four Important findings, existing evidence only, no new browser requests. Independent re-review will judge only those changes and regressions.
- T-105 follow-up1 measured13/15 fetched/decoded images,11 provisionally relevant,2 unsuitable graphics,2 unresolved; zero exact/near duplicates across78 decoded pairs. Final follow-up2 checks full crops, actual ordinary fallback paths and empirical default-deny hold count; no multi-day/population forecast claimed.
- T-105 final author result: all13 publisher files and16:9crops inspected,4 allowed Commons fallback files tested,3 relevant; empirical test held1/15. One square publisher photo needs subject-preserving framing. This is first-day convenience evidence, not production forecast; independent review pending.
- T-101 correction author verified15 saved-pixel records and19 supplemental ad observations without refetch, preserving88 final rows; scoped re-review round1 now running.
- T-307 return-visit hypothesis assigned to original implementer: investigate real browser cross-site navigation with valid cookie before any change. Preserve Secure/HttpOnly/CSRF controls; fakecredentials only. This is required remembered-device behavior, not a new feature.
- Second quota interruption: automatic approval review could not launch browser tests; it explicitly did not classify the action unsafe. Owner confirmed reset; authorized launch retried normally, no bypass. T-101 final numeric correction resumed from saved state after same quota error, not a new measurement retry.
- T-101 accepted after final scoped round2: all four Important findings addressed, prior88rows preserved, six tall-gap values and provenance independently verified. No new source requests in correction rounds. Two original Minor findings remain deferred; ink-only metrics and unmeasured sticky trajectory explicit.
- T-201 visual shell implementation started from accepted reference; no cards/data pipeline yet. T-307 independent security review runs in parallel (read-only app).
- T-307 remembered-device bug reproduced Strict→Lax RED/GREEN; root reran lint/typecheck14unit tests,5E2E and productionbuild successfully after quota reset. Independent review confirmed noindex missing on normal trailing-slash308 responses and successful optimizer public-cache behavior; small config correction forthcoming.
