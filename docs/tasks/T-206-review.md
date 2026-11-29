# T-206 independent mobile review

Reviewed 2026-11-29. **T-206 remains partial.** All 30 own baselines passed at the five mobile widths in three successive runs. The full visual suite returned 12 passes and one failure. The failure is the 360 px headline transplant under the current per-channel comparator. The saved pair passes a standard anti-alias-aware comparison at the same 1.5% limit. [Acceptance criteria](../../Dobrovinky_implementation_plan_v2.md#phase-2--static-mobile-prototype) · [Visual suite](../../e2e/visual.spec.ts) · [Author evidence](T-206-report.md)

## Critical

None.

## Important

1. **Use the intended anti-alias tolerance for the headline transplant.** The current full suite exits 1 at the headline assertion. Its existing RGB rule flags 1,487 of 21,504 pixels (6.915%). The same-photo crop scores 0.000% and the ordinary menu row scores 1.250% unmasked. The headline evidence below supports a 1.5% gate with standard Pixelmatch anti-alias detection at threshold 0.1 for this headline crop. Keep the 6.915% unmasked measurement in the output, assert the 336 × 64 box and matching two lines, and check the 32 px stride, the line ink bounds within 1 px, and exact computed 24 px size, regular weight and navy `rgb(0, 0, 102)`. Keep the current image and menu gates. The comparison would establish acceptance for the sampled photo and headline components. The two screenshots have different surrounding card content and spacing under the approved preview scope. [Failing assertion](../../e2e/visual.spec.ts#L155) · [Reference measurements](../reference/inventory.md#original-and-progressive-walk-samples) · [Owner amendments](../../Dobrovinky_implementation_plan_v2.md#15-owner-amendments-and-deferred-backlog--2026-11-28)
2. **Assert the retained lead geometry at the five widths.** The retained-component pass currently checks other home primitives while the home lead is sampled only in the 360 px transplant. Encode the independently passing home lead title x/width and type and image x/width/height under the existing ±1 px checks. The same local spot check confirmed matching title x/width for suggested, timeline, category lead and category compact, matching compact category photo geometry and matching article perex x/width across all five widths. The article body paragraph's outer box is 12 px farther right and 24 px narrower because the padding is on its parent, yielding the reference's 12 px text gutters. These retained measurements can extend the permanent checks without prescribing story heights or page offsets that depend on copy, populated jokes and removed reservations. The current checks are representative. [Retained comparison](../../e2e/visual.spec.ts#L109) · [Named measures](../reference/component-measurements.json) · [Article CSS](../../app/clanek/%5Bslug%5D/article.module.css#L16)

## Minor

- Consolidate the visual README after the correction. Its initial paragraphs describe limited shell coverage, a masked-only menu gate and the old serif stack. The follow-up records the new coverage, the full unmasked menu assertion, the fallback and the actual headline failure. Spell out which local tests skip when their ignored inputs are absent. Skipped transplants supply zero reference-comparison evidence. [Run instructions](../visual/README.md)

## Headline evidence

The saved 336 × 64 reference crop is byte-identical after decoding to the crop at x=12 and y=136 in the existing PNG. A fresh Chromium crop is byte-identical after decoding to the saved local crop, both with viewport-only mode and with the T-101 iPhone 13 identity and DPR 1. A locator screenshot and the same rectangle in a full-page screenshot also match. Chromium's `CSS.getPlatformFontsForNode` identifies system Georgia for all 50 rendered glyphs. The earlier `Georgia, serif` declaration produces the same pixels. Forced Gelasio produces 16.132% raw difference. The reference reports a computed `Georgia, serif` stack. The capture lacks a record of its actual rendered face and rasterization settings. [T-101 capture method and font evidence](../reference/T-101-report.md) · [Current feed styles](../../app/feed.module.css)

The pair wraps after the same word. Using pixels with red channel at or below 128 for bounds, the first line covers x=1–291 and y=6–28 in both crops, and the second covers x=0–268 and y=38–60. Both use navy `rgb(0, 0, 102)` on white. Of the 2,913 local pixels meeting the ink threshold, 2,528 also meet it in the reference and 385 are local-only. Every raw difference over 30/255 falls within one pixel of at least one ink mask. The common 3 × 3 ink interiors have zero differences above that cutoff. None of the tested integer translations of up to two pixels improves the raw percentage. The evidence localizes the observed difference to glyph-edge coverage and darkness. It supports an anti-alias allowance with separate geometry and style checks. The rationale does not depend on a font substitution for this run.

| Control | Playwright Pixelmatch at 0.1, anti-alias detection on |
| --- | --- |
| Actual pair | 292 of 21,504 (1.358%) |
| Move the local crop 1 px horizontally | 1,485 (6.906%) |
| Move the local crop 2 px vertically | 2,079 (9.668%) |
| Add a 0.5 px text stroke, same 336 × 64 crop | 1,413 (6.571%) |
| Change text color to `rgb(140, 35, 38)` | 1,472 (6.845%) |
| Force regular Gelasio, same 336 × 64 crop | 1,374 (6.390%) |
| Force Georgia 700 | 336 × 96, rejected by box and weight |
| Change navy blue from 102 to 103 | 292, rejected by the exact color assertion |

At the same 0.1 threshold with anti-alias detection disabled, the actual pair differs at 1,728 pixels (8.036%). The ordinary pair passed the installed Playwright image comparator with `maxDiffPixelRatio: 0.015`. Use the anti-alias-aware result for the gate after the retained geometry and color checks. Retain the existing RGB result as measured evidence.

## Verification and limits

- `./node_modules/.bin/playwright test --config=.local/no-password.config.ts e2e/visual.spec.ts --workers=1` against the running loopback preview exited 1 with 12 passed and one failed. The two subsequent runs filtered to `mobile reference geometry and own snapshots` each passed 5/5. Snapshot updates were disabled throughout. The own snapshots hide the Next development indicator via screenshot CSS and use the installed Playwright defaults, a Pixelmatch threshold of 0.2 with zero allowed counted mismatches. Snapshot readiness waits for fixed-header CSS, image decode and fonts. Own regression stability supplies no cold first-frame measurement. [Readiness and snapshots](../../e2e/visual.spec.ts#L1)
- The app tree in the saved production QA copy differs only in five `Gelasio` insertions into existing Georgia stacks in the feed and category styles. The `public`, `fixtures` and `lib` content agrees with that copy. The article already prioritizes Gelasio. The current fallback test confirms declared stacks and a loaded face for one Czech sample. The production FCP and zero layout-shift observations are from the earlier copy. First painted appearance, current-build production CLS, physical Android fallback and other engines remain unverified. [Earlier production probe](T-206-report.md) · [Fallback test](../../e2e/visual.spec.ts#L92)
- Both source PNGs and the local configuration are ignored. The local route serves the transplant photo from memory to the review browser. The app files and own baselines were untouched during review. [Local transplant](../../e2e/visual.spec.ts#L155) · [Ignore rules](../../.gitignore)

RESULT T-206: partial<br>
Changes: `docs/tasks/T-206-review.md`<br>
Validation: full mobile visual suite 12 passed and 1 failed, five-width snapshot assertions passed in three successive runs, local crop and negative control probes recorded above<br>
Findings: current headline gate fails, approved anti-alias tolerance can pass the measured headline at 1.358% with concrete regression controls, retained lead checks can be strengthened without app changes<br>
Risks: reference glyph face and rasterization metadata, physical Android fallback, other engines and production first frame remain unverified<br>
Blockers / questions: the current headline assertion still fails pending the scoped test correction
