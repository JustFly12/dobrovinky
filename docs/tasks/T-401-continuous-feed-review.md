# T-401 continuous feed review

2026-11-30, Europe/Prague. Independently accepted `b5eaf09` for D-016. [Current requirements](../../SPEC.md) · [Decision](../../DECISIONS.md) · [Review runbook](T-401-review-web.md)

- The Chromium replay compared every body paragraph and visible tag with all 50 local corpus entries. At 360, 375, 390, 412 and 430 CSS px, the six score buttons stayed in one row with visible labels, tap targets at least 44 CSS px in both dimensions, and no horizontal page overflow.
- Score taps preserved the feed URL, scroll position and a draft on a different story. A delayed save did not block a different card. A stale tab showed the current score while keeping its draft, and retry saved a new revision. Keyboard submission, interrupted requests, the plain form's return to the saved card and restart persistence also passed.
- A separate HTTP replay created and edited a rating with the parent commit, then opened the same disposable SQLite file with `b5eaf09`. The profile export matched on upgrade. The old story URL opened its anchor in the complete feed, the old `/rate` path accepted an edit, and earlier text and reasons stayed readable after corpus replacement. An obsolete feed form returned 409 without writing a revision.

`npm test` passed 208 tests. `npm run typecheck`, `npm run lint`, `npm run test:security` (four tests), `git diff --check b5eaf09^ b5eaf09` and `DOBROVINKY_EDITORIAL_TEST_CORPUS=.local/editorial/stories.json node --import tsx tests/editorial-review/mobile.ts` passed. Test writes used disposable databases. Physical mobile Safari, genuine owner judgments and full T-401 editorial calibration remain outside this verification.
