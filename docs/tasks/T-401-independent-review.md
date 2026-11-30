# T-401 independent review

2026-11-30, Europe/Prague. Reviewed the local review app at `5f726e9`, the initial story corpus at `2e54990`, and the two T-405 source candidates at `b2c0407`.

## Initial finding

Discovered Reddit links retain the post ID and destination, but the corresponding UTC post time is missing from the story manifest, rendered review and exported rating snapshot. All seven brief IDs and outbound publisher URLs match the saved Reddit retrospective exactly, and all seven timestamps are recoverable there. The publisher date already has its own field. The review therefore needs a separate optional discovery timestamp to meet the current provenance requirement. [Requirements](../../SPEC.md) · [Browser discovery evidence](../research/sources.md#browser-discovery-verified-2026-11-30)

## Verified locally

- The initial focused editorial suite passed seven tests. Chromium touch checks passed at 360, 375, 390, 412 and 430 CSS px, including the story body, publisher link, skip, score zero, edit to five, optional reason, keyboard submission and restart persistence. Typecheck, lint and four repository security tests passed.
- A separate disposable CLI replay verified sparse abstention and exclusion of the target's own source, including URL fragments and aliases. A weighted estimate moved from 2.5 to 3.9 after an edit. The profile kept four effective owner labels and six revisions, with the edited reason in the cited evidence.
- The isolated server checks rejected incorrect Host, Origin and form token, stale writes, and non-form submissions. The listener binds to `127.0.0.1`. The app escapes article text and reasons and uses a dedicated SQLite schema. The reviewed changes add no reader route. The tests used disposable databases, and the real ratings database was left untouched. [Review app](../../worker/editorial-review/server.ts) · [Ratings store](../../worker/editorial-review/ratings.ts)
- Rebuilding to a new temporary path produced a byte-identical corpus with 43 whole article extracts, seven labelled briefs, 50 distinct publisher URLs and 11 publishers. The replay verified the saved capture and paragraph hashes. The web review lists the publisher separately from the Reddit discovery link. [Preparation script](../../scripts/editorial/prepare.ts) · [Story examples](T-401-story-examples.md)
- Both T-405 item links and original SHA-256 values matched the ignored local record. The two source originals and separate Czech draft passed deterministic fit. Both candidates remain held for editorial decisions and translation integration. [Joke evidence](../research/chuck-norris.md)

## Correction accepted

`7087063` adds the archived UTC timestamps and `c35ab98` preserves them in the review and evidence. All seven real briefs round-tripped their separate publisher dates, Reddit post times and links through the review page, rating save, historical snapshot, profile export and scoring evidence in a disposable database. The pre-correction snapshot stayed readable and its new counterpart counted once in the effective profile. Replaying the corrected corpus reproduced the current file byte for byte. [Story parser](../../worker/editorial-review/story.ts) · [Review runner](T-401-review-web.md)

All 206 unit tests, the five-width Chromium check, typecheck and lint passed on the corrected code.

The rating tool provides advisory evidence for T-402. Genuine owner labels, the full T-401 golden set and evaluation, and integration with automatic screening remain pending. The provenance checks use the saved captures and retrospective.
