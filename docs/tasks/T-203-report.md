# T-203: mobile joke-card calibration

Verified 2026-11-28 against the existing local preview. Prototype only: these fixtures are not an approved production pool. No runtime AI, source acquisition, server restart, deployment, desktop work, or production fit validator was performed. T-204 owns that validator.

Two unmodified Alík fixture texts appear once each, after story 4 and after story 14 (the timeline). Their visible, accessible links lead to the exact observed listing pages, not an unverified item fragment. The two Yin road-accident examples remain calibration evidence only and never appear in the feed. Their observed source references are listing pages, not verified ordinal anchors. Source evidence: `docs/research/jokes.md` and `docs/research/joke-fixtures.json`.

Owner override replaces ad-sized geometry: populated cards grow naturally; no absent/invalid card or reservation is rendered. The two visible cards at 360/375/390/412/430 px had text widths 304/319/334/356/374 px. Their respective card heights were 123/123, 123/145, 123/123, 123/123, 123/123 px; text heights were 44/66 px at 360 and 375, and 44/44 px at the other widths. The feed retains 43 stories and 43 previews.

## Rules and handoff

`lib/joke-fit-rules.json` records Arimo 400 at 16/22 px, a 304 px minimum text width, maximum 160 Unicode code points, maximum 18 code points per unbroken word, five lines, no hard breaks, and fail-closed unsupported glyphs. Widths are measured from the bundled `@fontsource/arimo@5.3.0` font (Latin and Latin-ext WOFF2 hashes in the file), with kerning disabled. To reproduce, load the page in Chromium at 360 px, await `document.fonts.ready`, set canvas font to `16px Arimo` and `fontKerning` to `none`, measure every key in `advance_width_px` with `measureText`, multiply by 1.03, then round upward to 0.001 px. Recalibrate on any font, font file, size, line height, card padding, or minimum viewport change. T-204 must reject unsupported characters and malformed whitespace rather than substitute glyph widths; greedy wrap on spaces must also reject words wider than the text box. This is a conservative bounded prototype and does not establish supply, editorial suitability, or behavior of untested fonts/browsers.

`fixtures/joke-calibration/typography.json` contains explicitly labelled typography strings, not jokes. It tests Czech diacritics, five wide-glyph lines and a sixth, 18/19-character words, 160/161 characters, hard breaks, and an unsupported glyph. The Playwright helper is calibration-only and is not a production validator. All four sourced fixtures and all accepted synthetic fixtures were measured in the real card at each requested width; rejects are checked against the rules. The five-line wide-glyph fixture is the height boundary.

## Validation

- RED: Playwright at 360 px initially failed as expected with 0 cards versus 2; the first sandboxed browser launch was denied by macOS, so local Chromium was rerun with sandbox escalation.
- GREEN: `npx playwright test --config=.local/no-password.config.ts e2e/joke-card.spec.ts --workers=1`: 11 passed after adding all four source fixtures to the browser calibration.
- `npx playwright test --config=.local/no-password.config.ts e2e/joke-card.spec.ts e2e/feed.spec.ts --workers=1`: 22 passed before the final expansion of the calibration cases. Checks include each width, source links, story counts, previews, positions, duplicate prevention, no page/text horizontal overflow, bounded line height, and SSR empty/invalid data returning no markup.
- `npm test`: 13 passed; `npm run typecheck`: passed; scoped ESLint: 0 errors, one pre-existing `next/no-img-element` warning in `app/feed.tsx`. No build run per hub coordination.
- Independent visual review and T-204 validator agreement remain outstanding. Shared knowledge base and ledger are owned by the hub and not edited in this task.

## Review correction — 2026-11-28

Independent review found the emitted CSS had reset paragraph kerning to `auto`, despite the source declaration. The initial dimensions above were measured before this correction. Replaced the paragraph font shorthand with explicit family, weight, size and line-height properties, retaining `font-kerning: none`; the width table and its original font fingerprints remain unchanged because the canvas calibration already used `none`.

The new regression first failed at 360 px with computed kerning `auto` instead of `none` after loading the font. After the CSS correction, `npx playwright test --config=.local/no-password.config.ts e2e/joke-card.spec.ts --workers=1` passed 11/11: it loads the font for the full glyph table and awaits font readiness before measuring, asserts emitted computed Arimo / 400 / 16 px / 22 px / kerning none at all five mobile widths, and confirms the accepted wide-glyph boundary measures exactly 110 px (five 22 px lines) at 360 px. `npm test` passed 13/13 and `npm run typecheck` passed. The existing preview remained running and was neither built nor restarted. Independent scoped re-review remains pending.
