# T-103 sampling report

Status: **partial**. The harness exists; seven consecutive days of live measurement remain outstanding. The initial feed snapshot is not a daily yield measurement. Source eligibility and article extraction remain outside this task.

Implementation and operation: [sampling instructions](../sampling/README.md). Data: `.local/sampling/` (ignored), timestamped `runs/*.json` and `state.json`. Start `node worker/sampling/run.mjs watch` in the foreground and stop with Ctrl-C; report with `node worker/sampling/run.mjs report`. Requires Node and Python 3 standard library; Python is a documented deviation from Node-only parsing, locally verified as Python 3.9.6. No background service is installed.

Offline validation on 2026-11-28: `npx vitest run tests/sampling/harness.test.ts` tests robots specificity, metadata, report counting, redirect checks, closed robots handling, HTTP 404 and conditional requests. `npm run lint`, `npm run typecheck`, and `npm test` were also run; see final worker result for final counts and live-sample status. The harness reports failures instead of treating the previously observed Reddit HTTP 404 as a successful feed; a robots denial may prevent a fresh HTTP request.

Limitations: source language is configured rather than detected; exact link matching understates cross-source duplicates; metadata image URLs do not establish usable lead images. Publication dates and first snapshots are not a measure of newly arriving items. The report exposes actual run times and gaps, and does not claim a seven-day sample. Continue the foreground run for seven consecutive days and assess per-source failures, gaps and complete days before using the daily counts.

Initial bounded live run on 2026-11-28: 13:42:01–13:42:41 UTC, 22 source results, 18 HTTP 200 parsed feeds, Reddit robots-disallowed, NASA JPL and Positive News HTTP 403, and ArchDaily HTTPS-to-HTTP redirect rejected. Reddit was not fetched; T-102 had previously observed HTTP 404. Run files were moved from the temporary `.next/sampling/` location to `.local/sampling/` after the run completed. This is one snapshot, not sustained coverage.

Timing correction on 2026-11-28: the watch loop now waits 15 minutes after each complete cycle. Start-to-start cadence is 15 minutes plus cycle duration; per-source restart throttling, crawl delays and backoff still apply. A fake-clock three-cycle test reproduced 22 interval skips on the second cycle before the fix and verifies zero interval skips on all three afterward. No new live run was performed for this correction.
