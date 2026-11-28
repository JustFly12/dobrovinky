# T-101 reference audit for independent review

Verified 2026-11-28. The mobile component inventory and ad-slot matrix are ready for independent review. The samples cover the [home feed](https://www.novinky.cz/), [Domácí category](https://www.novinky.cz/sekce/domaci-13), [the sampled article](https://www.novinky.cz/clanek/zahranicni-evropa-co-se-stane-kdyz-rusove-ve-vesmiru-odpali-atomovku-40611002) and the open home menu.

## Capture method

Playwright Chromium used temporary contexts with the initial viewport set before navigation. The five mobile widths were 360, 375, 390, 412 and 430 CSS px under the iPhone 13 browser identity. The 768 and 1280 runs used the Chromium desktop identity. All viewports were 844px high at DPR 1. The owner-approved Agree choice was made on Seznam's consent screen in a temporary profile, with eight seconds for persistence. Only the in-memory consent storage state was carried forward.

The original pass produced 28 ignored full-page or menu captures. The earlier progressive mobile walk advanced 700px at 600ms intervals. The final review inspected the five full mobile screenshot sets and representative desktop views, then used bounded, separate visits to measure gaps in component geometry, controls and ad placements. These visits used the same three public URLs with no link traversal. The named measurements include their capture source. Document coordinates vary between passes as editorial text wraps or ads change. Within a single row of the final ad table, the slot and measured siblings share a page state. The first home slot's preceding gap is labeled as coming from separate earlier measurements.

- [Component inventory](inventory.md) lists the visible component types and maps each mobile width to named geometry.
- [Machine-readable spec](spec.json) links to [the named measurements and tokens](component-measurements.json). [Progressive walk](walk-classified.json) and the [separate spacing pass](spacing.json) preserve the earlier dynamic samples.
- [Ad slots](ad-slots.md) records outer and inner reservation geometry, padding, sequence and spacing, including the footer partner ad missed by the initial label filter.
- The source images, page code and fonts were not copied into project deliverables. Captures and audit scratch material are under git-ignored `reference-captures/`.

## Findings

At all seven widths and on all three pages, the header remained at viewport y=0 at the top, after scrolling down to y=1,000 and back to y=300. The mobile header is 56px high. The mobile menu opens beneath it. Regular rows use a 44px line height, a 1px divider and a 44×44px expansion target where applicable. Its sampled branch adds 308px for seven submenu rows, and the expanded menu scrolled 723px without moving the document at any of the five widths. The desktop menu starts with a dimmed backdrop and visible compact sublinks in a left-hand drawer. Its 376px-wide primary list starts at x=30. At 768 the layouts use one main content column and a three-card home lead grid. At 1280 the home and article add side columns, and the footer partner cards display in a four-card row.

The 768 category document reported a 970px scroll width in both the original and final geometry visits. The measured ad body there was 970×310 inside a 768px-wide reservation. Requesting horizontal scroll with that ad in the viewport left the document at x=0 in Chromium. Fresh 360–430 documents matched their viewport widths. This is separate from the older resized-only mobile overflow observation.

The 390 home lead headline measured Georgia 24px/32px regular, in `#000066`; compact titles measured 18px/22px, with about 95×63px thumbnails. The home lead's rendered box is 3:2, and the category and article leads are about 16:9. The article showed the eBook and comments actions beside narration, and the 390 image-info button measured 24×24px. The discussion and share row wrapped to 44px at 360 and was 22px at 375–430 in the targeted control visit.

The first home square display reservation is the viewport width by viewport width plus 19px at every mobile width. Its publisher shell occupies the placement after the lead and three compact cards. The home also showed inline native stories and a separately styled sponsored partner row below the category navigation. The article's first display accepted a tall delivery in separate visits at 390, 412 and 430. The short post-discussion display was measured at all five widths. The table preserves the actual variation in deliveries, including a centered 300px creative in an article in-body slot and fresh runs in which a native row did not fill.

## Corrections from independent review

Corrected the four Important findings using the saved screenshots and numeric captures. The five mobile cartoon comment icon and count records now use the visible red ink, and ten home/article topic-caption records use the visible near-white ink. Their DOM dimensions and computed styles remain unknown. [Independent review](T-101-review.md#important), [pixel measurements](inventory.md#pixel-measurements-for-the-comment-control-and-topic-caption)

The original mobile article's third display now has separate records for the labeled unit, the occupied wrapper and the frame at all five widths. The 360 spacing visit's 300×319 unit has its own record. The first tall article placement at 390, 412 and 430 has a measured sticky ancestor and a separate publisher reservation. Its threshold and full scroll trajectory remain unmeasured. [Original mobile ad variants](ad-slots.md#original-mobile-article-display-variants)

Added the occupied desktop top takeover on all three pages at 768 and 1280, the two in-body desktop native promotions, and the two original 1280 category display variants. The native promotions use painted outer bounds and insets derived from the saved headline, image and paragraph boxes. Computed card padding remains unknown. [Desktop ad observations](ad-slots.md#desktop-identity-observations)

Validation verified 15 ink records and 19 additional ad observations against the saved pixel measurements or source JSON. All 88 final-visit mobile ad rows still match their existing measurements for order, boxes, padding, local row and gaps. The package is ready for scoped re-review. [Machine-readable evidence](component-measurements.json), [final-visit rows](ad-slots.md#slot-structure-and-spacing-measured-in-the-final-geometry-visit)

The final correction verified the remaining tall-display spacing from the original perex, publisher reservation and following body paragraph boxes. The before/after gaps are 24/23.9px at 390, 24/24px at 412 and 24/24px at 430. Each record points to its source elements and includes both boxes. [Scoped re-review](T-101-rereview.md), [tall display table](ad-slots.md#original-mobile-article-display-variants), [baseline spec](spec.json)

## Font finding and substitute

The computed editorial stack was `Georgia, serif`. The top bar and menu declared `"Trivia Seznam", Helvetica, Arial, sans-serif`. Controls such as dates, breadcrumbs and some utility panels separately specify Arial. Storm Type Foundry identifies Trivia Seznam as its customized Trivia Sans for Seznam. [Storm Type Foundry](https://www.stormtype.com/custom-fonts/trivia-seznam)

Propose **Gelasio** for the Georgia-based editorial role. Its upstream project documents compatibility with Georgia metrics for regular and bold (including italics) and publishes the font under OFL 1.1. For the Arial utilities and as the initial candidate for the Trivia-based shell, propose **Liberation Sans**, an OFL 1.1 family designed for Arial-compatible metrics. [Gelasio](https://github.com/SorkinType/Gelasio), [Liberation Fonts](https://github.com/liberationfonts/liberation-fonts)

On one independent Czech fixture at 16px, browser-canvas advance widths were 397.54px for the computed Trivia family, 431.14px for Arial and 431.63px for Helvetica. The resulting 92.2% Trivia-to-Arial ratio is a candidate check for T-201. T-201 owns the final substitution and metric tuning against Czech text, weights and wrapping. The browser may substitute some glyphs.

## Acceptance evidence and limits

- **Mobile component inventory.** Each type listed in the visual checklist has a named measurement at 360, 375, 390, 412 and 430. Repeated content instances use representative measurements. The video marker, poll fills, cartoon comment ink and first ticker caption use rendered bounds from the original images. The other named mobile boxes use browser geometry. Repeated footer, menu and article controls are captured as reusable types.
- **Mobile ad slots.** The tables cover the observed placements and their publisher reservations, including square, shorter article, inline editorial-native and footer partner rows. They also preserve delivery-specific dimensions where the selected creative changed a reservation. An unfilled or different creative at another width is recorded as such. The interiors of third-party artwork and possible formats that were never served in the sampled visits remain unverified.
- **Artifact scope.** The data record style values, geometry, structural context and the sampled URLs. Photos, branding and other displayed material remain in ignored evidence. Source image placement and crop CSS are recorded, and crop decisions made before the browser received the image remain unknown.
