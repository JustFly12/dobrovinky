# T-205 independent review

Reviewed 2026-11-28. Recommend accepting the mobile article prototype. The brief’s language-switch checks passed. Full visual parity remains outside this result.

## Findings

- The tested prototype interactions produced no critical or important findings.
- The 40 Czech-only stories use the same three fictional body paragraphs under their individual headlines and perexes. This limits the variety available for checking article flow. The three paired articles have distinct, corresponding bodies. Severity is minor. [Article route](../../app/clanek/%5Bslug%5D/page.tsx#L13)
- The checked-in switch test verifies that the perex, caption and first paragraph change. The independent probe also checked their exact content, every subsequent paragraph and the `lang` attributes for all three paired articles at five widths. The coverage gap in the checked-in test is minor. [Article test](../../e2e/article.spec.ts#L25)

## Independent checks

Ran a one-off Playwright Chromium probe against the existing loopback preview using local network requests only. It exited 0. The preview was left running.

- EN, DE and FR at 360, 375, 390, 412 and 430 px, 15 combinations. Each article opened in Czech, switched to its exact paired original headline, perex, full body and caption, then returned to the same Czech text. The control retained the article URL and emitted zero requests during the round trip. The document stayed Czech while the switched content used its own language. Publisher, Czech translation disclosure and separate source link were visible in both modes. The probe confirmed the three 360 px home-feed links led to matching Czech detail content.
- At 360 px, Tab, Shift+Tab, Space and Enter operated the switch with visible keyboard focus. Chromium exposed the named group and buttons with pressed states. Both buttons measured at least 44 × 44 CSS px at all tested widths. No page-wide horizontal overflow was detected. Dedicated screen-reader testing remains unverified.
- Mobile reading geometry used 12 px text gutters, a 24/32 headline, 19/29 perex in `rgb(140, 35, 38)`, 18/27 body, and a full-width 16:9 image followed by caption, perex and body. At 360 px, the demo headline starts at y=120 and the images start at y=356–388. The measured reference headline and image start at y=188 and y=476. The reference includes additional preceding chrome and metadata. The prototype adds the demo label and language disclosure. It omits the source publication date. Pixel parity remains unverified. [Reference inventory](../reference/inventory.md#original-and-progressive-walk-samples)
- Anonymous Czech-only article returned 200 and had no switch. The held fixture and three unknown slugs returned 404. Their raw HTML contained none of the held original headline, body or source URL. The synthetic publisher links were checked against the fixture values without opening external pages.

No application files were changed during this review.
