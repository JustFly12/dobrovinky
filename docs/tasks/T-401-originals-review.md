# T-401 independent review of full publisher articles

Initial review on November 30, 2026 of `5acc00c`, `16009df` and `4121cd6`.

## Finding requiring correction

**Grist ratings could be recorded against an earlier capture digest.** The review
form posted a hash of the local record, which contained the URL and capture
digest. It did not establish what the live iframe displayed. In a disposable
Chromium review, the same story and stored digest accepted ratings both after
the mocked publisher response changed and after the frame failed to load.
The saved history also renders the current frame at the same URL. This breaks
D-017's requirement that a rating stay with the text shown. The hub's check
of all ten live paragraphs establishes that the frame matched at that time.
It does not establish a stable snapshot for later ratings.

## Verified on the initial slice

- The offline rebuild matched the staged 50-entry corpus byte for byte.
  Comparing against the preserved prior feed found the same order and IDs,
  with 43 existing articles and both blocked briefs unchanged. All five
  replacements kept the publisher URL, dates, discovery link, language and
  tags. The two briefs remain the American Red Cross and The Guardian.
- Independent parsing of the saved publisher pages matched each local
  headline, byline, date and body. MIT News had 21 text paragraphs and three
  inline links, Mongabay had seven and three, KPBS had 18 and zero, and LAist
  had 12 and six. All four body and first/last paragraph digests matched
  the manifest. The body boundaries excluded banner photography and caption,
  advertising, the audio player, and unrelated story cards where applicable.
  Required local attributions and linked credits rendered with the articles.
- Chromium at 360, 375, 390, 412 and 430 CSS px verified the feed, in-place
  controls and exact rendered corpus text. The archived brief and replacement
  use distinct content hashes. Existing tests verified independently stored
  ratings, rejected a stale brief submission, and exercised escaped text and
  validated credit and body links. They also confirmed that the allowed
  sandboxed iframe blocked script execution.
- All 213 unit tests, typecheck, targeted lint, four repository security tests
  and `git diff --check` passed. Tests used disposable databases and mocked
  publisher navigation.

## Correction verified

On November 30, 2026, the independent re-review accepted `b20d543` and
`676cebf` for the five available originals. The rebuild changes only Grist
from the initial expansion. The fixed record matches the official download's
headline, 13 ordered paragraphs and all eight link labels and destinations.
It preserves the opening attribution and two closing notices. The ten reporting
paragraphs match the captured publisher page through the ending. The four
manifest digests match. The publisher HTML package and text records remain
ignored local files.

An independent Chromium check blocked all external requests, seeded ratings on
the five earlier briefs in a disposable database and switched to the corrected
corpus. The five originals showed the exact text, credits and links above six
initially unselected score controls. Grist fit all five mobile widths, and a
rating saved its fixed snapshot, still visible after removing the corpus.
The feed made zero external requests and retained the restrictive CSP. The
retired live record is rejected in the feed. Its historical ratings remain
read-only and excluded from effective taste labels, as verified by the
disposable legacy-rating test.

Fresh validation passed all 213 unit tests, typecheck, targeted lint, four
repository security tests, `git diff --check` and the corrected 50-story
Chromium suite at 360, 375, 390, 412 and 430 CSS px. American Red Cross and
The Guardian still show their labelled briefs pending source text.
