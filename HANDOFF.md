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

### Direct publisher newsroom

On December 1 the local mobile preview gained a real review card above the two released fixtures. It links to the complete publisher original of “Making Peace With a Himalayan ‘Ghost’” and its 0–5 controls on the private review server. The real article is a review candidate. The owner can rate it before model processing. [Read and rate the story](http://127.0.0.1:3219/review#story-ImFydGljbGUtOGMzM2ViN2MwMDE0OTU0YjI2YTk1YzFlIg).

A separate [loopback RSS preview](http://127.0.0.1:3221/) shows two synthetic stories released by the regular worker, with source attribution, full text and working local WebP images. At 390 px the headlines and previews wrapped without horizontal overflow. It uses the ignored `.local/tasks/direct-news-recovered/snapshot.sqlite` and an isolated app with private settings. To restart the preview from this checkout, run `cd .local/tasks/direct-news-app && ./node_modules/.bin/next dev --webpack --hostname 127.0.0.1 --port 3221`. Its foreground launcher can be stopped independently of the 3000 and 3219 servers.

The real November 30 intake is in `.local/direct-news-launch/news.sqlite`. It has 85 distinct items, including 69 awaiting editorial screening across all five feeds; the Reddit routes are disabled. Keep this queue intact for the configured model run. [Setup and controls](ops/ingestion/README.md#run-with-direct-publisher-feeds) · [Live extraction evidence](docs/tasks/T-302-direct-live-sample.md) · [Deployment and domain options](docs/tasks/T-106-deployment-options.md)

### Owner story review

Open [the rating page on this Mac](http://127.0.0.1:3219/review). It shows 50 real stories from 11 publishers in one continuous feed. Every article ends with an optional reason and six inline scores. Tapping saves in place. The review app runs as a separate loopback process. Of the seven Reddit-discovered entries, five now display fixed full publisher texts with a short introduction, and the Red Cross and Guardian entries await supplied originals. The 43 other articles keep their previous review versions. To add an owner-supplied original from this Mac, copy the article text and run `npm run editorial:import -- guardian --clipboard`, or supply saved HTML with `npm run editorial:import -- red-cross --file <path>`. If pasting the command into Terminal, paste it before copying the article, then return to Terminal and press Enter. Add `--preview` to inspect the result first. Refresh the review page after import. Scores and reasons survive restarts in the private editorial SQLite database. If the computer restarts, run `npm run editorial:review` from the checkout. The routine queue, the source captures and the reader demo have separate storage. [Review runbook](docs/tasks/T-401-review-web.md) · [Corpus provenance](docs/tasks/T-401-story-examples.md)

## What can proceed next

- D-019 connects the quarter-hour news worker from approved Reddit OAuth discovery through LLM screening, full publisher extraction, image review, Czech translation and release. A production-mode localhost test reached the public reader with recorded Reddit, publisher and model responses. The hosted system is inactive. No live OAuth or model credential was available, the provider budget page required sign-in, and live source coverage and G4 are still pending. D-020 extends that implementation to previously unseen publishers. The original five pilot routes matched one of 111 distinct URLs in the retrospective. Current discovery and extraction evidence is in the acquisition report. [Server runbook](ops/ingestion/README.md) · [Reddit access](docs/tasks/T-302-reddit-acquisition.md)
- The owner closed T-103 on November 30. The hub verified and stopped the original collector at 08:54 Prague. Its 53 saved runs and the separately dated Reddit retrospective remain available. Leave the collector stopped. [Sampling record](docs/sampling/README.md)
- T-401 can proceed. The local editorial queue contains 50 real examples for the owner's judgments. The offline news path is integrated. The owner-labelled evaluation, live fidelity measurements and full failure suite remain outstanding. The separate Chuck Norris candidates and Czech draft are documented in [source research](docs/research/chuck-norris.md).
- G0 and G2 passed. D-021 authorizes one local paid editorial evaluation after the dedicated project is configured. Recurring G3 API use and G4 provisioning/deployment await owner approval. The runtime API cap is $10/month. Do not push or change the unrelated bot.
- Mobile widths are 360/375/390/412/430. Desktop work needs explicit permission. Keep anonymous access, robots exclusion, visible article previews and omission of empty ad/joke reservations. Header and whole-site language backlog remains deferred.
- Continue with named native profiles, fresh contexts and independent review. At most two workers, one when both ready tasks require Sol. Preserve the two-correction cap, exclusive explicit-path staging and per-task commits. The hub owns the ledger and workspace knowledge maintenance.
