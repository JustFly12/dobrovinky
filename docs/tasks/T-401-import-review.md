# T-401 independent review of local article imports

Initial review of `f7f3011` on November 30, 2026. Parsing needs correction before accepting the importer for owner use under D-017.

- Body-only text and HTML passed validation with the paraphrased brief headline. A complete text selection with a question-mark headline put that headline in the body and also used the brief headline. Plain text produced no introduction even when the selection contained one. HTML without a recognized standfirst also produced no introduction. See `scripts/editorial/import-article.ts` lines 151–159 and 177–226.
- In a text selection with headline, standfirst, byline, date and body lines, the date became a body block. Mixing blank-line and single-line boundaries merged two separate reporting paragraphs. Adding common Guardian end-of-article labels after the final paragraph caused a complete selection to fail the ending check. See `scripts/editorial/import-article.ts` lines 177–222.
- Saved HTML with the exact canonical URL, one primary `articleBody` and one sibling semantic related-story card was rejected before the parser considered the primary body. See `scripts/editorial/import-article.ts` lines 130–145.

The 23 editorial tests passed with disposable databases and an ephemeral loopback listener. A separate disposable copy exercised the actual `npm run editorial:import` entry point on a UTF-8 saved HTML file with spaces in its path. Preview left the import directory absent. Apply and identical retry worked. Two separate CLI processes tried to replace the same stored hash. One succeeded and the other reported the stale preview. A refresh showed the winner. Stale rating submissions returned 409, and SQLite kept separate reason and text snapshots for the brief, original import and replacement.

The local overlay directory and record were created with modes `0700` and `0600` and matched `.gitignore`. The review rendered no external script or image from the saved input and retained its restrictive content policy. The importer uses a local file or macOS `pbpaste` and has no HTTP path. Checks used synthetic selections and representative HTML layouts. The two exact owner copies and the real macOS clipboard path remain unverified. Preview remains necessary to confirm complete source boundaries when omitted reporting ends on a complete sentence.

## First correction

Independent replay against `6477043` passed the seven original reproductions. Both body-only formats use the publisher headline and a short editorial introduction. Punctuated headlines, identification of a supplied standfirst, article date and Guardian footer removal, paragraph order, and canonical HTML with a sibling story card matched the expected snapshots. All 29 editorial tests passed on disposable loopback.

A Guardian section label immediately before the exact publisher headline and byline still became the title. The true headline became the introduction in that case. A separate last-modified header became a body block. Hard-wrapped saved text with blank lines between paragraphs split into extra body blocks. These three cases were reported for the final correction.

## Final acceptance

Independent review accepted `cb7fe33` on November 30, 2026. Twelve representative HTML and text fixtures matched the exact headline, introduction and ordered body expected for both publishers. The original cases and all three later reproductions passed. A mismatched canonical and an explicit continue-reading prompt were rejected.

A fresh disposable run exercised the npm command with saved clipboard-style text. It verified preview, idempotent retry, correct framing, private modes, and a single winner when two separate processes tried to replace the same record. Review refresh displayed the winning text. Stale submissions returned 409, and each of the three ratings retained its own text and reason. All 228 unit tests, typecheck, targeted lint and four repository security tests passed. The two real owner copies remain pending.
