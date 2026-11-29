# T-105 correction re-review

Reviewed 2026-11-28. **Accepted.** The important counter issue and both minor scope and methods issues from the independent review are closed. [Initial review](T-105-review.md) · [Correction handoff](../tasks/T-105-review-fix.md)

- An offline Node assertion reconstructed 13 decoded and 13 visually classified publisher rows and 78 unordered publisher-image pairs from the row counts. The duplicate counters now read 13 / 13 / 78 and agree with the canonical totals. The saved sample still has 15 stories and four Commons fallback cases with three visual matches. [Image results](images.json)
- The methods distinguish 14 OG/Twitter metadata candidates from 13 publisher image URLs fetched. The Good Good Good host returned HTTP 403 for robots before an image request. The fallback scope is explicitly limited to the metadata probe, and the Vědavýzkum intro image, Guardian in-article rendition and Dezeen hero are named as unchecked alternatives. [Methods and fallback coverage](images.md)
- The recorded 1/15 held is conditional on the tested candidates and editorial and crop assumptions. The square trophy is provisionally usable in full and may require a different framing or rendition to avoid an additional hold. The study gives no production forecast. [Visual method and held share](images.md)

The assertions and close reading used the saved reports. This re-review did not acquire images, recalculate hashes or repeat the visual audit. The original first-day sample and inline-rendition limitations remain.
