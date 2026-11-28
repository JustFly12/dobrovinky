# T-101 scoped re-review, round 1

Reviewed 2026-11-28 against [T-101](../tasks/T-101.md) and the four Important findings in [the independent review](T-101-review.md#important). The evidence for the corrected geometry is sound. Specification acceptance remains partial because the tall mobile display records still omit same-capture surrounding spacing.

1. **ADDRESSED — cartoon comment control and ticker caption.** Recomputed all five icon/count boxes from saturated red pixels, plus all ten first-caption boxes from near-white pixels. They match the document boxes in the JSON and inventory. The ticker's local box is `[220,28,98,11]` after subtracting the baseline frame origin `[0,60]`. The actual ticker anchor also has measured styles and geometry in `topEmbed.topicTile`. The element-specific comment hit area and caption computed styling remain unknown, and the records clearly identify the visible ink geometry. [Inventory](inventory.md#pixel-measurements-for-the-comment-control-and-topic-caption), [named measurements](component-measurements.json)
2. **ADDRESSED — centered article display.** Verified all five original records against the indexed label, wrapper and frame in `spec.json`. The 360/375/390 units are 300×269, 300×269 and 300×319 within full-width wrappers. The 412/430 originals are full-width. All five rows have 24px before and 32px after in the same capture. The separate 360 300×319 unit matches its `spacing.json` record and retains the limits of that run. [Placement table](ad-slots.md#original-mobile-article-display-variants)
3. **ADDRESSED — desktop formats.** Verified the six top takeover wrapper/frame pairs and gaps, both desktop in-body native painted surfaces and measured content insets, and the two original 1280 category alternatives. The desktop native records make the approximation and unknown computed card padding explicit. The actual outer sizes, content insets and surrounding spacing are present. [Desktop ad observations](ad-slots.md#desktop-identity-observations)
4. **NOT ADDRESSED in full — tall mobile display.** Confirmed each sticky ancestor, its frame bounds and its separate publisher reservation at 390, 412 and 430. The correction satisfies the original sticky-position evidence request. The new records and the tall ad table omit the neighboring spacing required for each observed format. The exact local gaps are already available in `spec.json` from the 19px perex above the reservation and the first 18px body paragraph below it. Add the two source boxes and gaps to `widths[width].article.additionalAdObservations` where `format` is `article-first-tall-display`, and show both gaps in the tall table. [Placement table](ad-slots.md#original-mobile-article-display-variants), [baseline measurements](spec.json)

| Width | Perex `[x,y,w,h]` | Next body paragraph `[x,y,w,h]` | Gap before / after, CSS px |
|---:|---|---|---|
| 390 | `[0,758.6,390,261]` | `[0,1606.5,390,297]` | 24 / 23.9 |
| 412 | `[0,770.9,412,261]` | `[0,1648.2,412,297]` | 24 / 24 |
| 430 | `[0,781,430,261]` | `[0,1682.3,430,270]` | 24 / 24 |

The 390 gap already appears in the final-visit mobile rows. The final 412 and 430 visit served square alternatives, so their rows cannot replace the original tall observations. The actual sticky thresholds and full trajectory remain unmeasured. The documented positioning mode is sufficient for the original review finding.

Independent Node and Sharp checks recomputed 15 ink bounds and verified 19 additional ad observations against the saved baseline JSON, spacing JSON or PNG pixels. All 88 final mobile Markdown rows match the pre-correction review manifest text and their current JSON fields. No new Important issue was found beyond the tall-format spacing above. Prior Minor notes remain deferred.

## Final verdict, round 2

Reviewed 2026-11-28. **T-101 passes independent review.** All four Important findings are addressed. The evidence supports the geometry and ad placement records within the documented capture limits.

| Finding | Final status |
|---|---|
| Mobile cartoon comment control and ticker caption | ADDRESSED |
| Centered mobile article display | ADDRESSED |
| Desktop takeovers, native promotions and category formats | ADDRESSED |
| Sticky tall mobile display and surrounding spacing | ADDRESSED |

Each tall-format JSON record references the original perex at `elements[15]`, the first body paragraph after the reservation at `elements[20]`, and the original reservation and sticky frame. The document boxes independently yield before/after gaps of 24/23.9px at 390, 24/24px at 412, and 24/24px at 430. All three Markdown rows match the JSON and source boxes. [Ad-slot table](ad-slots.md#original-mobile-article-display-variants), [named measurements](component-measurements.json), [baseline spec](spec.json)

Focused structural checks confirmed the first three corrected findings still match their verified evidence. All 88 original final-visit Markdown rows match the saved pre-correction text byte for byte and reconcile with the current JSON. The original spec, spacing and progressive-walk JSON match their manifest SHA-256 digests. Prior Minor items remain deferred. Exact DOM metrics for the ink-only elements and the tall frame's full scroll trajectory remain unmeasured.
