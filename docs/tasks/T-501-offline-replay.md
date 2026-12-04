# T-501 offline replay and fault coverage

Verified locally on 2026-12-04, Europe/Prague. The completed 14-hour capture and replay fulfill the T-501 capture requirement under D-024. A separate 96-slot simulation covers release, six required faults and five mobile widths. The captured cohort produced zero releases, so a mobile check of a release from that cohort remains unverified. [Plan acceptance](../../Dobrovinky_implementation_plan_v2.md#phase-5--integration-operations-and-deployment) · [Test](../../tests/editorial/t501-offline-replay.test.ts)

## Saved RSS poll

The T-302 manifest dates the five 200 responses to November 29, 20:14:34–20:14:48 UTC (21:14 Prague). Each file matched its recorded byte size and SHA-256. The ordinary ingestion worker read those exact XML bodies through its injected transport into a fresh database. All five polls succeeded. Of 90 parsed entries, 84 were admitted as distinct source items. The worker queued 68 and held 16. The replay produced zero public rows. Original feed bytes stayed in ignored local storage. [Hash and size fixture](../../tests/editorial/fixtures/t501-replay.ts) · [T-302 intake evidence](T-302-direct-live-sample.md)

| Source | Nov 29 XML entries | Nov 29 queued / admitted | Nov 30 live queued / admitted |
| --- | ---: | ---: | ---: |
| Sciencemag.cz | 10 | 5 / 10 | 5 / 10 |
| MIT News | 50 | 41 / 48 | 41 / 48 |
| Upworthy | 10 | 8 / 10 | 9 / 10 |
| Reasons to be Cheerful | 10 | 7 / 8 | 7 / 8 |
| The Optimist Daily | 10 | 7 / 8 | 7 / 9 |
| **Total** | **90** | **68 / 84** | **69 / 85** |

The separate November 30 live poll had one more queued Upworthy item and one fewer Upworthy hold, plus one more Optimist hold. The remaining source totals match. The counts come from distinct polls and do not establish which individual articles changed. Only seven entries in the November 29 XML carry a publication timestamp within November 29 Prague time, even though all five feeds were fetched that evening. [November 30 independent intake review](T-501-direct-news-review.md#direct-feed-intake-and-publication)

## Portable 96-slot simulation

The test starts at 20:15 UTC immediately after the recorded poll and advances the worker through 96 quarter-hour slots. Its feeds reuse the five existing reduced RSS structures and sample publication timestamps. Test-authored routes, headlines, previews, article bodies, image credits and artificial rasters keep the fixture redistributable. The reduced entries exercise both eligible and excluded categories. Publisher and model response bodies are supplied in process. DNS and HTTP cannot fall through to real publishers or providers. The worker opens a fresh writer per slot and uses real SQLite, extraction, spending receipts, local image storage, release scheduling and reader projections. [Reduced RSS structures](../../tests/ingestion/fixtures) · [Replay fixture](../../tests/editorial/fixtures/t501-replay.ts)

The first slot publishes nothing. Two candidates ultimately publish with summary, full-article, image and Czech fidelity passes in the stored receipts. The native Czech story has a prepared Czech edition and the English story retains its complete original alongside the Czech edition. A summary rejection receives no publisher article request. An alternate article template and a category hold stay private. The test checks the public rows for unexpected headlines as releases accumulate. After the two releases it checks that each complete public row and its corresponding publication state survives the injected failures and subsequent slots.

| Injected fault | Observed result |
| --- | --- |
| Publisher feed returns 503 | The previously published publisher's poll records `http-503` and eventually clears the error after a good response. No additional model call is made during the feed faults. |
| RSS contains an item followed by malformed XML | The poll records `feed-malformed`. None of the partial batch is admitted. |
| Editorial model returns 503 during summary screening | The candidate is held with `editorial-screening-failed`, makes no publisher article request and leaves one unknown billing liability. |
| Publisher HTML lacks the required article body template | The candidate is held with `article-template`. No full review is requested. |
| Immutable file-store create throws | One write is attempted after image review. Its reservation stays unknown and the candidate is held with `image-storage-or-commit-held`. |
| Worker database path is removed temporarily | Opening the writer fails before any source or model dispatch. The unreviewed candidate is still queued after restoration and only then gets a fresh simulated rejection. The warmed web reader separately returns 503 while the primary is absent and serves both reviewed articles and their digest-verified WebP leads after the file is restored. |

## Mobile result

Production Next.js and headless Chromium tested the resulting two-story feed at **360, 375, 390, 412 and 430 CSS px**, height 844. At each width, the home and category routes displayed both Czech headlines and unclipped previews, the expected lead image proportions and the home thumbnail dimensions. All four reader routes fit the viewport, with no blank joke placeholders. The English article switched headline, preview, body and caption together and back, retained the same photo and issued zero requests on toggle. The native Czech article rendered without a language switch. The browser blocked and tracked any request off the isolated loopback origin. [Browser assertions](../../tests/editorial/fixtures/t501-replay-mobile.ts)

Reproduce the full checkpoint with the ignored archive available and local Playwright Chromium installed:

```sh
DOBROVINKY_T501_CAPTURE_DIR=.local/tasks/t302/recorded-feeds \
  DOBROVINKY_T501_MOBILE=1 DOBROVINKY_NEWS_HTTP_TEST=1 \
  npm test -- --maxWorkers=2
```

With no archive, the portable worker and fault test still runs. `DOBROVINKY_T501_MOBILE=1` enables the replay-specific browser assertions independently. The separate `npm run test:visual -- --workers=2 --update-snapshots=none` run passed 13 checks on its larger synthetic data set, including layouts that the two-story replay does not populate.

## Evidence before the December 3 capture

The T-103 sampler archive contains parsed metadata and observation gaps. The November 30 extraction sample follows a later intake and covers selected publisher pages. The private December 1 live run is a single held story. These archives informed the protocol for matching observed feed responses to publisher HTML, credited images and digest-bound offline editorial responses. Hosted dependency recovery and live editorial yield remain outside this offline test. [Sampler record](../sampling/README.md) · [Selected-page sample](T-302-direct-live-sample.md) · [Private edition review](T-501-czech-edition-review.md)

## Archive readiness check (2026-12-03)

Rehashed the five saved November 29 feed responses. The manifest still supplies one poll, all HTTP 200, with no conditional validator history. Of the 68 queued candidates, 27 had matching earlier publisher HTML from T-102. Two had an archived image matching the first credited lead from the production extractor. A local replay extracted the complete Sciencemag article and snow-leopard original, matched the exact credited image URLs and recorded SHA-256 digests, and decoded the images at 960×677 and 1800×1200 respectively. These older image records lack per-request timestamps. They are useful for rehearsing article and image capture and do not establish matched same-day coverage or publication approval. [Image study](../research/images.md) · [Image index](../research/images.json)

The capture protocol calls for a disposable recording of the five enabled publisher feeds. Start without cached validators and record 56 quarter-hour slots over 14 hours. Preserve each poll’s actual start and finish time, HTTP status, conditional request and response validators, and the bounded response bytes and hash when present. Record deferrals, failures and missed slots explicitly. Use the existing gateway’s pacing and access checks.

Choose a small cohort under a rule declared before recording, aimed at a Czech original, a foreign original and a held case. Capture complete publisher HTML and credited lead bytes through the gateway as the eligible stories arrive. Keep captures private and bind each byte stream to its URL, observed time and hash. Replay in disposable SQLite and local media with a fixed clock, controlled transport, and adjudicated offline editorial responses identified as stand-ins. Reject replay requests without matching evidence and rerun the six faults and five mobile widths. Report live editorial yield separately from this test.

At this checkpoint, the saved poll, simulation, both production HTTP workflows and replay-specific browser checks passed all 340 tests. The December 3–4 evidence appears below.

[Implementation plan for the one-shot recorder and replay](../superpowers/plans/2026-12-03-t501-recorded-day-capture.md).

## First recorded window (2026-12-03 to 2026-12-04)

The owner approved a 14-hour first run on the Mac. The isolated recorder started at **23:02:52 Prague on December 3** and has 56 quarter-hour slots ending at **13:02:52 Prague on December 4**. At startup AC power was present. The detached recorder PID was `15508` and its `caffeinate` child PID was `15510`. Before sending any signal, verify the live process identity and the `20261203T220252Z` run argument. The new capture does not use the retired sampler or the live publication database.

The first slot received HTTP 200 from all five feeds. The recorder held a Czech candidate without a credited lead and captured a foreign publisher article with its credited image. The eight bodies from that slot matched their recorded lengths and SHA-256 digests. The private archive is `.local/t501-captures/20261203T220252Z/` and its sanitized log is `.local/t501-captures/20261203T220252Z.log`. `session.json` describes the planned window, `slot-*.json` contains observations, and `manifest.json` records completion. Keep partial observations and use receipts to establish actual coverage.

The recorder used `--hours 14 --run 20261203T220252Z`. Its CLI writes a fresh private destination and caps it at 256 MiB. Real requests use the established fetch gateway. D-024 accepts this recording for the duration requirement and waives the additional 10 hours.

At launch the recorder passed seven focused offline tests, 347 tests in the full replay-enabled suite, typecheck and lint.

Independent review found three limitations in the live recorder version (`41b29e4`). A delayed final slot could start another request after the planned end, a gateway denial could be recorded with an HTTP-like status from preflight, and captured raster bytes had only a metadata check. The active recorder keeps the original version for the duration of this run. When reading this archive, exclude out-of-window observations, treat failures without a usable HTTP response as gateway evidence, require a parsed baseline for conditional `304` playback, and apply `publicProvenanceUrl` and `fingerprintRaster` to every captured image before replay. The first captured MIT News raster passed both checks at 900×600 on December 3.

Future captures use receipt version 2. They check the deadline before dispatch, mark preflight errors separately, retain malformed feed bytes without using them as validator baselines, and apply the production URL guard and full raster fingerprint before accepting a cohort image. Five focused regressions cover the corrections, and the replay-enabled suite passed all 352 tests. A repeated `304` can still leave the cohort incomplete after a hold. Report the resulting cohort as observed.

## Verified 14-hour replay (2026-12-04)

The final manifest matches the session record and all 56 immutable slot receipts. The approved window ran from December 3 at 22:02:52.340 UTC to December 4 at 12:02:52.340 UTC (23:02:52.340 to 13:02:52.340 Prague). The final slot completed at 11:47:56.204 UTC, followed by the remaining quarter-hour wait. The manifest finalized at 12:02:52.347 UTC. All 56 slots were observed, with zero missed slots, out-of-window observations or gateway-only statuses. This was quarter-hour sampling.

| Feed | HTTP 200 | HTTP 304 |
| --- | ---: | ---: |
| Sciencemag.cz | 4 | 52 |
| MIT News | 56 | 0 |
| Upworthy | 2 | 54 |
| Reasons to be Cheerful | 2 | 54 |
| The Optimist Daily | 2 | 54 |
| **Total** | **66** | **214** |

Every `304` links to the digest of the most recent successfully parsed `200` for that feed and has matching request validators. The archive uses 4,912,803 bytes of its 256 MiB cap. All 22 unique body files, including RSS, publisher HTML and one credited image, matched their receipt sizes and SHA-256 digests. The five matched originals yielded one MIT News article with a credited 900 × 600 image and four Sciencemag articles without a credited lead. Production URL provenance and full raster fingerprint checks passed for the MIT image, and its body was served through the gateway in offline playback.

The ingestion worker polled five sources in each of 56 disposable SQLite slots using the recorded responses. The transport served synthetic allow rules for publisher robots preflight, checked the actual conditional headers and denied unrecorded routes. An offline queue drain processed the five matched articles after feed playback. Five digest-bound summary stand-ins asked to read the full text. Their five adjudicated full-text stand-ins rejected three originals and passed two, which the image stage held as `no-suitable-image`. The MIT original was screened out for editorial fit. The replay produced zero public rows. Stand-ins represent offline editorial judgments and provide no live yield estimate.

The six fault scenarios and five mobile widths were exercised on the portable simulation's two released stories. The captured cohort produced no release to test in the production reader. All 56 observed slots fulfill the accepted recording duration.

Reproduce the recorded window, portable faults, mobile checks and production HTTP workflows with both private archives and local Playwright Chromium:

```sh
DOBROVINKY_T501_WINDOW_DIR=.local/t501-captures/20261203T220252Z \
  DOBROVINKY_T501_CAPTURE_DIR=.local/tasks/t302/recorded-feeds \
  DOBROVINKY_T501_MOBILE=1 DOBROVINKY_NEWS_HTTP_TEST=1 \
  npm test -- --maxWorkers=2
```

Keep the adjudicated `20261203T220252Z-stand-ins.json` beside the capture directory in ignored local storage. Its feed and HTML digests bind it to the matched cohort. Its second pair of digests binds the worker's summary input and extracted text. The captured archive is unchanged. Portable archive and deny-by-default tests run without private files.

On December 4 the full replay command passed all 359 tests. Typecheck, lint and all four repository security tests passed.

## Private real-story trial (2026-12-04)

D-026 authorized one private trial using the live model and the disposable local reader, capped at $0.64 over at most two UTC billing days. D-027 raised the daily cap for this trial to $3 on December 4 UTC only. The standard $0.32 daily limit applies on other days. The $10 monthly cap and $0.64 trial limit applied throughout.

The offline preflight admitted one saved Sciencemag.cz article through the ordinary upload and extraction path. Its two publisher paragraphs and credited 960 × 677 image matched the saved artifacts. This article uses the earlier publisher capture and image study. The preflight made zero publisher or model calls.

The previous project key returned HTTP 401 to a model metadata request. Its replacement was supplied privately. The trial used the rechecked GPT-5.4 mini snapshot and standard rates. The full-text review initially spent $0.002763, which left too little room for the $0.318432 image reservation. The dated cap change applied to the trial's December 4 accounting row. The same saved item resumed from its settled full-text pass. [Verified model rates](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

The full-text and image reviews passed. The image review settled at $0.003051. The Czech draft and its built-in revision both chose shortened scope for a 432-word source. The offline replay of those exact bound responses reproduced the hold and isolated the scope validation failure in both drafts. Sources of up to 600 words require full coverage. The deterministic check ran before the model fidelity check. The worker recorded `editorial-preparation-failed`, and the disposable database contained zero Czech editions and zero reader releases.

All four live responses settled on December 4 UTC at $0.015600 total. Outstanding reservations and unknown charges were zero. SQLite integrity and foreign-key checks passed. Include this confirmed cost from the isolated ledger when reconciling the month before any later approved live work. The one-time overnight verification was canceled after completion.

## Private real-story continuation (2026-12-04)

D-029 authorized one private continuation on the same saved Sciencemag article, with up to $0.20 in new model charges under the standard $0.32 daily and $10 monthly limits. A disposable SQLite copy reopened only the previous editorial-preparation hold. The original trial record was preserved. The normal writer accepted the digest-bound original and existing confirmed full-text and image passes in the copy. The offline preflight rechecked image provenance and the source raster and matched the size and SHA-256 of all five stored renditions. Only Czech draft and factual-verification calls were eligible. Rechecked the same model snapshot and rates on December 4. [Model documentation](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

A separate dry run drove the same held-copy recovery through the ordinary release and reader using two fixture responses. It verified the stored renditions and opened no paid requests. A fresh isolated Next.js production build passed. Keep the fixture release separate from live editorial evidence.

The owner supplied a replacement key through secure entry. It was saved in the restricted local project configuration outside Git. The continuation reused the confirmed full-text and image results and settled two drafting calls for $0.011364 in new charges, with zero outstanding reservations or unknown charges. Reconcile this increment together with the original $0.015600 for a total of $0.026964 across this story's two private trials. The continuation has zero Czech editions and zero reader releases.

Both new drafts used full coverage. Each inserted one caption even though the extracted original had zero. Offline replay of the exact bound results reproduced `invalid-captions` for both drafts. The drafts were held before factual verification. The draft and revision schemas now require exactly the original caption count, with an empty array when the original has no captions. The separate image alt text and existing caption and credit checks still apply. The schema correction was verified offline. [Supported schema constraints](https://developers.openai.com/api/docs/guides/structured-outputs#supported-schemas)

The original and continuation records remain separate under `.local/`. The continuation evidence and settled receipts are under `.local/t501-private-continuation-20261204/live/`.
