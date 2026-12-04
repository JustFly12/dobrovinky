# Dobrovinky handoff

Updated 2026-12-05, Europe/Prague. **Start the next chat here.** Keep this file as the single current overview. At each accepted checkpoint the hub updates the state, evidence and next ticket below. The original implementation plan supplies ticket definitions, the ledger supplies history, and linked reports supply detail when a ticket needs it.

## Resume in the same checkout

Use `/Users/evgeniy-mac-home/evg-repoz/dobrovinky` on local `main`. The latest private trial checkpoint is `5d70646`. The offline follow-ups and their validation are recorded below and in the ledger. Check `git status --short --branch`, `git log -3 --oneline` and current listeners before writing or starting a service.

Apply the [workspace instructions](../AGENTS.md), [project instructions](AGENTS.md) and [workspace summary](../knowledge-base/projects/dobrovinky.md). Read the [current requirements](SPEC.md), [decision index](DECISIONS.md) and relevant entries in the [ledger](LEDGER.md). Later owner decisions supersede older plan language. Local commits are authorized. Pushing, provisioning, domain registration and changes to the unrelated bot require separate authorization.

## Models and ticket ownership

The coordinating hub is GPT-6.2 Sol. Keep each worker in a fresh context with one ticket, the relevant paths and fixtures, a concrete acceptance check and the applicable spending permission. Give reviewers the changes and acceptance criteria. The native profiles below are the configured assignments.

| Work | Default assignment |
|---|---|
| Fixtures, inventories, documentation and routine checks | `dv_routine` · Terra low, the project’s fallback for Luna |
| Source research, corpus and Czech copy checks | `dv_researcher` · Terra medium |
| Mobile comparisons | `dv_visual` · Terra high |
| Implementation and integration | `dv_builder` · Sol medium |
| Independent code review and difficult debugging | `dv_reviewer` · Sol high |
| Rare feedback on a consequential unresolved architecture or security question | `dv_architect` · Astra high, with one specific question and the smallest relevant evidence packet |

Routine coordination, implementation and first-line review use Terra or Sol. An older ticket naming the architect can use its Sol fallback. The hub records the reason when it escalates to Astra. These are development models. The deployed application's API model, subscription credits and runtime limits are separate.

Run at most two workers, or one when both ready tickets need Sol. Each agent validates and commits its own task, with one exclusive staging window at a time, explicit paths and the repository secret/path checks. Get independent review where the ticket requires it. Allow at most two correction attempts per task, each with a changed instruction. The hub owns the ledger, this handoff and required workspace knowledge maintenance. D-032 authorizes the hub to approve a scoped private one-time model run below $0.50 in worst-case new charges. Apply the existing UTC-day and $10 monthly caps, reconcile earlier reservations and keep broader evaluation, recurring paid processing and deployment gated.

## Product and accepted work

Dobrovinky is a mobile Czech good-news reader for the owner and friends. Stories should feel calm, interesting and credible. The owner rates examples to calibrate future selection. Routine publication is designed to work unattended. The mobile widths are 360, 375, 390, 412 and 430 px. Keep anonymous access, robots exclusion, visible perex and images. Omit empty ad/joke slots. Desktop work, the header redesign and whole-site language selection remain deferred.

| Tickets | Outcome |
|---|---|
| T-000–003 | Environment, native agent profiles, G0 worker smoke test and repository scaffold completed. |
| T-101–106 | Completed the Novinky mobile audit, source/extraction research, preliminary image and joke feasibility, and architecture choice. The owner closed T-103 after retrospective evidence. The stopped sampler retains 53 runs, 624 candidate observations and 118 benchmarks. Preserve the captures and leave it stopped. [Sampling record](docs/sampling/README.md) |
| T-201–206, T-307 | Mobile feed, cards, articles, language switching, populated joke cards and visual suite accepted. G2 approved. T-307 retired the visitor password and retained indexing controls. T-207 is deferred. |
| T-301–306 | Persistence, ingestion, images, joke rotation, feed/release assembly and database-backed mobile reader accepted locally. T-305 added Prague release scheduling and snapshot cursors. T-306 verified writer-to-reader behavior, including withdrawal and restore. [Database guide](docs/database/README.md) |
| T-401–403, T-501 | The private calibration desk, screening, budget controls, edition generation, factual checks and offline reader integration work. Schema 11 preserves the publisher original, Czech edition and its verified evidence. The offline follow-up passed the six-fault matrix and five-width replay checks. D-024 accepts the verified 14-hour capture. Broader editorial calibration remains open. [Czech edition review](docs/tasks/T-501-czech-edition-review.md) · [Offline replay](docs/tasks/T-501-offline-replay.md) |

## Direct publisher newsroom

Five enabled RSS sources supply candidates directly: Sciencemag.cz, MIT News, Upworthy, Reasons to be Cheerful and The Optimist Daily. The real intake stored **85 distinct items**, including **69 queued for screening** and 16 held by the category filter. Six of seven live sample pages extracted across the five feeds. The private rerun left the snow-leopard candidate in the intake queue and created zero public article rows. [Ingestion and restart instructions](ops/ingestion/README.md) · [Live extraction sample](docs/tasks/T-302-direct-live-sample.md)

Reddit is a discovery source. Follow a submission to its publisher and retain discovery and publisher attribution separately. The November 23–29 browser lookback found 113 posts, 111 distinct outbound URLs and 70 hostnames. D-020 supports previously unseen publishers. Recorded inputs passed the automated path to the mobile reader. Reddit Help acknowledged the free read-only access request on November 30. Approval, deletion handling and live unattended discovery still need verification. Reddit returned HTTP 403 to headless Chrome on Hetzner on December 3 and to graphical Chrome on December 4. The graphical run showed a block page and zero post cards. The cause and live unattended ingestion remain unverified. Both live Reddit routes are disabled. [Reddit access and evidence](docs/tasks/T-302-reddit-acquisition.md)

The worker checks enabled sources roughly every 15 minutes when scheduled. A clear exclusion can stop a candidate early. **A summary that lacks detail advances to the complete publisher article.** Assess wholesomeness and reader fit before writing. A passing story receives a Czech headline, informative perex and readable body. Long originals generally aim for 300–450 body words and a 35–60-word perex. Short stories can stay short. Nine complete Novinky articles had a 361-word median body and 48-word median perex. Preserve the complete original, attribution, material caveats and photo credits. The worker allows one targeted content revision followed by a fresh factual check. A failed check holds publication. [Length evidence](docs/research/novinky-story-length.md) · [Edition decision](docs/adr/0003-czech-editorial-editions.md)

## Owner story review

[Read and rate the Czech snow-leopard story](http://127.0.0.1:3219/review?edition=cs#story-ImFydGljbGUtOGMzM2ViN2MwMDE0OTU0YjI2YTk1YzFlIg). The desk has 50 real examples from 11 publishers in one scrolling feed. Each has tags, an optional reason and six 0–5 buttons on one line. Ratings are bound to the text shown. The December 3 check found **50 rated versions**. The English snow-leopard original and the private Czech edition each received **4/5**, revisions 32 and 33. Genuine ratings inform future screening without requiring the owner to approve each story. Five of seven Reddit examples have full publisher text. The Guardian and American Red Cross examples remain labelled briefs pending usable originals. [Desk runbook](docs/tasks/T-401-review-web.md) · [Corpus provenance](docs/tasks/T-401-story-examples.md)

**What happened to the snow-leopard story.** The first live assessment rejected the sparse summary. Under D-022 the same summary advanced and all 21 source paragraphs passed editorial review for low stress, credible local reporting and a hopeful community-led outcome. The 1,567-word original warranted shortening. One draft dispatch timed out, another produced 880 words, and the shorter draft and its revision were held. The automated revision changed a Himalayan ibex into a tahr. A separately edited **41-word Czech perex and 308-word body** passed independent Czech review after a more precise attribution. The API checker also held that copy, citing in part qualifications already present. The displayed Czech copy is private and labelled accordingly. The owner’s rating and the automated publication decision are separate evidence. [Recorded results](LEDGER.md) · [Review of the automatic drafts](docs/tasks/T-501-czech-edition-review.md)

**Runtime spending.** The dedicated OpenAI project showed an enforced $10 monthly limit and $93 in organization credits before the first run. The worker reserves each request against $0.32/day and $10/month. The first evaluation used `gpt-5.4-mini-2026-03-17` and cost $0.001445. D-022 added $0.046025 confirmed, bringing the two runs to **$0.047470 confirmed**, plus **$0.059610 reserved** for a timed-out request with unknown billing. Keep that reservation until provider reconciliation. The local restricted Responses key had a one-day expiry and the original price card expires December 3 at 00:00 UTC. D-021/D-022 authorized these private runs. Recurring paid calls, another paid benchmark and deployment still need their respective approvals.

**Opening pilot.** The private queue contains 76 distinct candidates dated November 23–December 4. In D-031 the saved Pontevedra full-text pass and credited illustration passed verification. The factual check held the exact 310-word draft. Both D-030/D-031 settled $0.016745 in total, with zero open reservations, unknown charges or releases. The owner marked the exact 355-word revision Ready under D-033. The D-033 check held the revised draft after one factual request. It settled $0.005935 against a $0.076035 reservation bound, with zero open reservations, unknown charges or releases. Across all three Pontevedra trials, $0.022680 settled. The prior hold and the new result are preserved. An offline audit of all 12 objections found several allegedly missing details in the perex or body and identified the street chronology as a precision concern. [Pilot runbook](ops/ingestion/README.md#private-pontevedra-revision-check) · [Factual replay](docs/tasks/T-501-pontevedra-fidelity-replay.md)

## Local services and private evidence

All three ports had loopback listeners at handoff. Recheck before restarting any process. Keep private captures, databases, credentials and model outputs outside Git.

| Location | Purpose |
|---|---|
| [Rating feed](http://127.0.0.1:3219/review) | Current private reading copy and version-specific ratings. If stopped, start with `npm run editorial:review`. Corpus and ratings live under `.local/editorial/`. The prior English corpus is `stories-before-czech-desk-version.json` there. |
| [RSS preview](http://127.0.0.1:3221/) | Isolated mobile preview with two released fixtures and a card linking to private review. Uses `.local/tasks/direct-news-recovered/snapshot.sqlite`. If stopped, run `cd .local/tasks/direct-news-app && ./node_modules/.bin/next dev --webpack --hostname 127.0.0.1 --port 3221`. |
| [Mobile demo](http://127.0.0.1:3000/) | Earlier 43-story fixture reader, isolated from the real intake. Its fixture database is `.local/preview-t306/visual.sqlite`. |
| `.local/direct-news-launch/` | Real `news.sqlite`, schema-10 backup, selected publisher capture, immutable v1/v2 reviews, draft/recovery artifacts, ledger and journal. `private-czech-reading-copy.json` is the separately edited copy. Use saved artifacts or a disposable DB copy for offline investigations. The worker-only configuration stays private. |

Jokes are secondary to news quality. T-304 counted 65 deterministic fit passes and zero quality approvals at its last acceptance. Czech jokes use existing wording. D-015 also adds sourced Chuck Norris jokes, preserving originals and faithful Czech translations. Two such examples and one Czech draft were recorded. [Joke source evidence](docs/research/chuck-norris.md)

## Offline checkpoints and remaining queue

T-401’s first offline checkpoint is accepted (`3689378`, citation correction `47ac52f`). Eight claim-level cases distinguish the real ibex-to-tahr substitution from supported wording and qualifications already present. The automatic hold and both version-bound 4/5 ratings were verified. The December 5 archive sweep (`ff077ce`, `e202a06`) reached 205 distinct provisional T-103 summary cases, including 24 hard negatives. All 420 previously unlabelled first snapshots were inspected. The replay archive supplied one supplemental provisional hard negative (`aaa7ab9`), giving 25 across both sources before independent label and identity review. D-034 authorizes additional verified full stories and saved publisher captures. Four full-story additions (`e2d550d`, `e5b738a`, `a45cf5c`, `54f99af`) bring the combined set to 242 cases and 61 provisional hard negatives, including eight Czech full stories. This reaches the numerical target before independent grouping and label review. The split stays provisional pending that review. Owner ratings are separate from summary labels. [Czech replay](docs/tasks/T-401-czech-factual-calibration.md) · [Calibration increments](docs/tasks/T-401-calibration-set.md)

T-501 replayed 56/56 slots of the 14-hour publisher capture (`44e93e3`). It verified 280 feed responses, 22 archived bodies and five matched originals. Three offline editorial rejects and two image holds yielded zero releases. The separate 96-slot simulation verified two reviewed releases through six faults and five mobile widths, and the full enabled suite passed 359 tests. D-024 (`bddf529`) accepts the capture duration and waives the additional 10 hours. [Replay evidence](docs/tasks/T-501-offline-replay.md#verified-14-hour-replay-2026-12-04)

| Ticket | Worker and deliverable | Done when |
|---|---|---|
| **T-401 / T-402 / T-403 · Extend offline calibration** | Terra adds source-bound labels and hard negatives, prioritizes complete originals and audits near duplicates before setting the split. Review the evidence with Sol. | Reach the plan’s ≥200 examples and ≥60 hard negatives. Keep genuine owner judgments distinct from provisional labels. Prove any proposed screening or verifier change on held-out material and preserve real-error holds. |
| T-404 / T-405 · Live evaluation and joke quality | Terra research/routine after G3 authorization. Compare quality and cost, including Czech editions. Review existing jokes separately. | Quantified results against the budget and editorial targets, with reasons for rejection. |
| T-502–505 · Operate and deploy | After dependencies, Sol handles operations, security work and deployment planning. Rare Astra feedback may address a specific high-risk unresolved question. | Verify restore, withdrawal, monitoring, provider headroom, source reuse and worker isolation. Obtain G4 before provisioning or deployment. The later deployment soak is separate from the closed sampler. |

The hosting proposal uses Vercel’s generated address, hosted libSQL, private R2 media and an isolated outbound worker on the existing Hetzner host. A single-host alternative was studied. Free-tier headroom and domain registrability still need verification. No domain was purchased and no hosted launch was authorized. [Domain, cost and deployment options](docs/tasks/T-106-deployment-options.md)
