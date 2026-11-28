# Reference ad slots — 2026-11-28

## Formats and responsive reservations

Each size below is the publisher's outer slot, including its label where present. The home feed's square display, editorial native stories and footer partner row were all measured at five mobile widths. The same layouts repeat in the category and article feed. Delivery also changed the reservation of some article display ads between visits. The table gives the observed variation, with the page-by-page sequence and spacing below.

| Viewport | Square display | Tall first article alternative | Original mid-article labeled unit / wrapper | Short display after discussion | Footer partner row, home / category / article |
|---:|---|---|---|---|---|
| 360 | 360×379 | Square observed | 300×269 / 360×269 | 360×297 | 360×108 / 360×143 / 360×108 |
| 375 | 375×394 | Square observed | 300×269 / 375×269 | 375×300 | 375×121 / 375×108 / 375×108 |
| 390 | 390×409 | 390×539 | 300×319 / 390×319 | 390×303 | 390×121 / 390×108 / 390×108 |
| 412 | 412×431 | 412×568.3 | 412×431 / 412×431 | 412×307 | 412×121 / 412×108 / 412×108 |
| 430 | 430×449 | 430×592.3 | 430×449 / 430×449 | 430×310 | 430×121 / 430×121 / 430×121 |

- **Display.** The measured outer reservation and iframe body have 0 px padding. The Arial 10px/15px label occupies 19px, with padding `0 6px 4px`. In the home feed the first display follows the lead and three compact stories, with 48px before the slot and 24px after it. The later home reservations sit after the poll and after the section groups, respectively. The article's short display sits 40px after the discussion group and 32px before related topics, with body heights 278, 281, 284, 288 and 291px. The mid-article placement also delivered a centered 300px-wide alternative in the original captures at 360, 375 and 390, with 30, 37.5 and 45px horizontal insets and measured frames of 300×250, 300×250 and 300×300. One separate 360 load reserved a 300×319 labeled outer unit. The full-width reservation was observed in the same placement at each of the five widths. The creative served at a given width can change independently of the page.
- **Editorial native story.** Full-width inline row, 12px inner padding, 1px top divider, a 95px thumbnail and a label with 3px vertical and 6px horizontal padding. The home live timeline uses a right thumbnail and the suggested, category and article lists use a left thumbnail. The vertical gap at the native row edge was 0px in the final mobile geometry visit, apart from subpixel rounding. This visit's 430 home and article each lacked one native delivery that was present at 430 in the progressive walk.
- **Partner recommendation ad.** The later ad shares the footer partner-card layout and can appear under the `Seznam Native` or `Seznam Advertorial` label. The labels were read in the screenshots and the row was measured on all three pages at all five widths. Its mobile template has 12px horizontal content inset, about 16px between image and text, and 12px spacing to an adjacent partner row where present. First, middle and last rows can have different vertical padding or border treatment. Headline wrapping accounts for further height variation. The image is about 16:9 and the label has padding `3px 6px`.

The category header's promotional strip belongs to the top editorial embed. It occupies a 52px-high mobile iframe and has separate geometry in the component inventory. Display measurements cover publisher reservations, including empty creative bodies. The dimensions and padding inside creative artwork are outside the measured publisher container.

## Original mobile article display variants

The third display sits between article body paragraphs. The original captures use centered labeled units at 360–390 and full-width units at 412 and 430. The labeled unit, layout wrapper and immediate frame ancestors each have 0px padding. The 19px label has padding `0 6px 4px`. The paragraph gaps are calculated from the occupied wrapper in the same baseline snapshot. [Baseline spec](spec.json), [named placement records](component-measurements.json)

| Width | Labeled unit x,y,w,h | Occupied wrapper x,y,w,h | Frame x,y,w,h | Gaps before / after |
|---:|---|---|---|---|
| 360 | 30, 4659.8, 300, 269 | 0, 4659.8, 360, 269 | 30, 4678.8, 300, 250 | 24 / 32 |
| 375 | 37.5, 4597.2, 300, 269 | 0, 4597.2, 375, 269 | 37.5, 4616.2, 300, 250 | 24 / 32 |
| 390 | 45, 4579.5, 300, 319 | 0, 4579.5, 390, 319 | 45, 4598.5, 300, 300 | 24 / 32 |
| 412 | 0, 4589.2, 412, 431 | 0, 4589.2, 412, 431 | 0, 4608.2, 412, 412 | 24 / 32 |
| 430 | 0, 4538.3, 430, 449 | 0, 4538.3, 430, 449 | 0, 4557.3, 430, 430 | 24 / 32 |

A separate 360 spacing visit measured the labeled unit at `[30, 4659.8, 300, 319]`. That visit records 0px unit padding and 1,850px to the nearest later `ARTICLE` box. Its wrapper, creative frame and adjacent paragraph gaps are unknown. [Spacing visit](spacing.json)

The first display placement after the perex had a tall frame with a `position: sticky` ancestor in the original 390, 412 and 430 snapshots. The sticky ancestor's box matches the frame box in each snapshot. Its top extends above the publisher reservation by 152.8, 161.9 and 169.9px respectively. The reservation establishes occupied flow height. Scroll thresholds and the full trajectory remain unmeasured. [Baseline spec](spec.json), [named placement records](component-measurements.json)

| Width | Labeled publisher reservation x,y,w,h | Frame and sticky ancestor x,y,w,h | Perex x,y,w,h | Next body paragraph x,y,w,h | Gaps before / after, px |
|---:|---|---|---|---|---|
| 390 | 0, 1043.6, 390, 539 | 1, 890.8, 388, 689.8 | 0, 758.6, 390, 261 | 0, 1606.5, 390, 297 | 24 / 23.9 |
| 412 | 0, 1055.9, 412, 568.3 | 1, 894, 410, 728.9 | 0, 770.9, 412, 261 | 0, 1648.2, 412, 297 | 24 / 24 |
| 430 | 0, 1066, 430, 592.3 | 1, 896.1, 428, 760.9 | 0, 781, 430, 261 | 0, 1682.3, 430, 270 | 24 / 24 |

Gaps use the publisher reservation and the neighboring perex and body paragraph from the same original capture. The JSON records their zero-based element indexes in the baseline spec. [Named placement records](component-measurements.json)

## Desktop identity observations

The original desktop captures show a filled top takeover with an ad control on all three pages. It is the first placement after the fixed header and before the next editorial or navigation component, which starts at y=282 at both widths. The publisher wrapper has 0px padding. [Baseline spec, first frame on each page](spec.json)

| Width | Pages | Occupied wrapper x,y,w,h | Frame x,y,w,h | Gaps to header / next component |
|---:|---|---|---|---|
| 768 | Home, category and article | 0, 56, 768, 166 | 0, 56, 766.8, 166 | 0 / 60 |
| 1280 | Home, category and article | 155, 64, 970, 210 | 155, 64, 970, 210 | 8 / 8 |

The original desktop article shows a labeled native promotion between paragraphs, before the suggested-story feed. Its outer box is the painted pale background measured from the screenshot. The observed content insets are 24px from the left edge to the headline and 24px from the image to the right edge at both widths, with 16px between the headline box and the image. The image starts about 16px below the card top. Computed card padding is unknown. [Baseline headline, image and paragraph geometry](spec.json), [screenshot and inset pointers](component-measurements.json)

| Width | Painted outer box x,y,w,h | Headline x,y,w,h | Image x,y,w,h | Paragraph gaps before / after, approximate |
|---:|---|---|---|---|
| 768 | 0, 1948, 768, 100 | 24, 1994.1, 584, 22 | 624, 1964.1, 120, 67.5 | 23.9 / 23.5 |
| 1280 | 132, 2082, 664, 106 | 156, 2128.5, 480, 44 | 652, 2098.5, 120, 67.5 | 23.5 / 24.5 |

The original 1280 category also delivered two size variants. Both occupied wrappers and inner labeled units have 0px padding. The first sidebar unit starts at the sidebar top and has 29px to the next sidebar unit. The lower wrapper follows the post-feed three-card grid by 40px and ends 32px before the first partner thumbnail. [Baseline labels and frames](spec.json)

| Placement | Original occupied wrapper x,y,w,h | Original labeled unit x,y,w,h | Original frame x,y,w,h | Later outer size |
|---|---|---|---|---|
| First sidebar, beside region panel | 836, 635, 300, 319 | 836, 635, 300, 319 | 836, 654, 300, 300 | 300×269 |
| Below post-feed grid | 132, 3840.8, 1016, 329 | 155, 3840.8, 970, 329 | 155, 3859.8, 970, 310 | 1016×519 |

The separate final 768 and 1280 visits recorded the following desktop deliveries.

| Width | Page | Outer display reservations in document order | Footer partner ad |
|---:|---|---|---|
| 768 | Home | 768×414.9 | 768×170.7 |
| 768 | Category | 768×264.4, with a 970×310 iframe body | 768×183.7 |
| 768 | Article | 736×433 and 768×414.9 | 768×170.7 |
| 1280 | Home | 300×269, twice 300×619, then 1016×519 | 223.5×232.7 |
| 1280 | Category | 300×269, 300×619 and 1016×519 | 223.5×210.7 |
| 1280 | Article | 300×269, 300×619, 664×392.5, 300×619 and 1016×519 | 223.5×232.7 |

## Progressive walk

Fresh accepted-consent mobile contexts. Walked each sampled page from top to bottom in 700px steps with 600ms pauses. The walk selected standard advertisement labels. The final geometry visit adds the visually identified footer partner slot. Frame is included only if it fits within the outer box.

| Width | Page | Type/order | Outer x,y,w,h | Label x,y,w,h | Observed frame x,y,w,h |
|---:|---|---|---|---|---|
| 360 | home | display 1 | 0, 916, 360, 379 | 0, 916, 360, 19 | 0, 935, 360, 360 |
| 360 | home | native card 2 | 0, 2117.9, 360, 109 | 12, 2130.9, 59.4, 22 | — |
| 360 | home | display 3 | 0, 3372.4, 360, 379 | 0, 3372.4, 360, 19 | 0, 3391.4, 360, 360 |
| 360 | home | display 4 | 0, 9722.3, 360, 379 | 0, 9722.3, 360, 19 | 0, 9741.3, 360, 360 |
| 360 | home | native card 5 | 0, 10405.3, 360, 121 | 119, 10418.3, 59.4, 22 | — |
| 360 | home | native card 6 | 0, 10778.3, 360, 121 | 119, 10791.3, 59.4, 22 | — |
| 360 | category | native card 1 | 0, 1126.5, 360, 143 | 119, 1139.5, 59.4, 22 | — |
| 360 | category | display 2 | 0, 2169.5, 360, 379 | 0, 2169.5, 360, 19 | 0, 2188.5, 360, 360 |
| 360 | article | display 1 | 0, 1075.8, 360, 379 | 0, 1075.8, 360, 19 | — |
| 360 | article | display 2 | 0, 2770.8, 360, 379 | 0, 2770.8, 360, 19 | 0, 2789.8, 360, 360 |
| 360 | article | display 3 | 0, 4659.8, 360, 379 | 0, 4659.8, 360, 19 | 0, 4678.8, 360, 360 |
| 360 | article | display 4 | 0, 6448.8, 360, 297 | 0, 6448.8, 360, 19 | 0, 6467.8, 360, 278 |
| 360 | article | native card 5 | 0, 7095.8, 360, 121 | 119, 7108.8, 59.4, 22 | — |
| 360 | article | native card 6 | 0, 7468.8, 360, 121 | 119, 7481.8, 59.4, 22 | — |
| 360 | article | display 7 | 0, 8122.8, 360, 379 | 0, 8122.8, 360, 19 | 0, 8141.8, 360, 360 |
| 375 | home | display 1 | 0, 926, 375, 394 | 0, 926, 375, 19 | — |
| 375 | home | native card 2 | 0, 2127.8, 375, 95.3 | 12, 2140.8, 59.4, 22 | — |
| 375 | home | display 3 | 0, 3357.1, 375, 394 | 0, 3357.1, 375, 19 | 0, 3376.1, 375, 375 |
| 375 | home | display 4 | 37.5, 9590.2, 300, 269 | 37.5, 9590.2, 300, 19 | 37.5, 9609.2, 300, 250 |
| 375 | home | native card 5 | 0, 10119.2, 375, 99 | 119, 10132.2, 59.4, 22 | — |
| 375 | home | native card 6 | 0, 10448.2, 375, 121 | 119, 10461.2, 59.4, 22 | — |
| 375 | category | native card 1 | 0, 1102.9, 375, 99 | 119, 1115.9, 59.4, 22 | — |
| 375 | category | display 2 | 0, 2079.9, 375, 394 | 0, 2079.9, 375, 19 | 0, 2098.9, 375, 375 |
| 375 | article | display 1 | 0, 1064.2, 375, 394 | 0, 1064.2, 375, 19 | 0, 1083.2, 375, 375 |
| 375 | article | display 2 | 0, 2693.2, 375, 394 | 0, 2693.2, 375, 19 | 0, 2712.2, 375, 375 |
| 375 | article | display 3 | 0, 4597.2, 375, 394 | 0, 4597.2, 375, 19 | 0, 4616.2, 375, 375 |
| 375 | article | display 4 | 0, 6298.2, 375, 300 | 0, 6298.2, 375, 19 | 0, 6317.2, 375, 281 |
| 375 | article | native card 5 | 0, 6970.2, 375, 99 | 119, 6983.2, 59.4, 22 | — |
| 375 | article | native card 6 | 0, 7343.2, 375, 121 | 119, 7356.2, 59.4, 22 | — |
| 375 | article | display 7 | 0, 8063.2, 375, 394 | 0, 8063.2, 375, 19 | 0, 8082.2, 375, 375 |
| 390 | home | display 1 | 0, 914, 390, 409 | 0, 914, 390, 19 | 0, 933, 390, 390 |
| 390 | home | native card 2 | 0, 2130.8, 390, 109 | 12, 2143.8, 59.4, 22 | — |
| 390 | home | display 3 | 0, 3367.1, 390, 409 | 0, 3367.1, 390, 19 | 0, 3386.1, 390, 390 |
| 390 | home | display 4 | 0, 9435.2, 390, 409 | 0, 9435.2, 390, 19 | 0, 9454.2, 390, 390 |
| 390 | home | native card 5 | 0, 10126.2, 390, 99 | 119, 10139.2, 59.4, 22 | — |
| 390 | home | native card 6 | 0, 10455.2, 390, 121 | 119, 10468.2, 59.4, 22 | — |
| 390 | category | native card 1 | 0, 1111.4, 390, 121 | 119, 1124.4, 59.4, 22 | — |
| 390 | category | display 2 | 0, 2088.4, 390, 409 | 0, 2088.4, 390, 19 | 0, 2107.4, 390, 390 |
| 390 | article | display 1 | 0, 1043.6, 390, 409 | 0, 1043.6, 390, 19 | 0, 1062.6, 390, 390 |
| 390 | article | display 2 | 0, 2633.6, 390, 409 | 0, 2633.6, 390, 19 | 0, 2652.6, 390, 390 |
| 390 | article | display 3 | 0, 4449.6, 390, 409 | 0, 4449.6, 390, 19 | 0, 4468.6, 390, 390 |
| 390 | article | display 4 | 0, 6111.6, 390, 303 | 0, 6111.6, 390, 19 | 0, 6130.6, 390, 284 |
| 390 | article | native card 5 | 0, 6786.6, 390, 99 | 119, 6799.6, 59.4, 22 | — |
| 390 | article | native card 6 | 0, 7115.6, 390, 121 | 119, 7128.6, 59.4, 22 | — |
| 390 | article | display 7 | 0, 7813.6, 390, 409 | 0, 7813.6, 390, 19 | 0, 7832.6, 390, 390 |
| 412 | home | display 1 | 0, 906.7, 412, 431 | 0, 906.7, 412, 19 | 0, 925.7, 412, 412 |
| 412 | home | native card 2 | 0, 2108.4, 412, 95.3 | 12, 2121.4, 59.4, 22 | — |
| 412 | home | display 3 | 0, 3343.4, 412, 431 | 0, 3343.4, 412, 19 | 0, 3362.4, 412, 412 |
| 412 | home | display 4 | 0, 9385.3, 412, 431 | 0, 9385.3, 412, 19 | 0, 9404.3, 412, 412 |
| 412 | home | native card 5 | 0, 10120.3, 412, 121 | 119, 10133.3, 59.4, 22 | — |
| 412 | home | native card 6 | 0, 10449.3, 412, 99 | 119, 10462.3, 59.4, 22 | — |
| 412 | category | native card 1 | 0, 1099.8, 412, 99 | 119, 1112.8, 59.4, 22 | — |
| 412 | category | display 2 | 0, 2049.7, 412, 431 | 0, 2049.7, 412, 19 | 0, 2068.7, 412, 412 |
| 412 | article | display 1 | 0, 1055.9, 412, 431 | 0, 1055.9, 412, 19 | 0, 1074.9, 412, 412 |
| 412 | article | display 2 | 0, 2667.9, 412, 431 | 0, 2667.9, 412, 19 | 0, 2686.9, 412, 412 |
| 412 | article | display 3 | 0, 4451.9, 412, 431 | 0, 4451.9, 412, 19 | 0, 4470.9, 412, 412 |
| 412 | article | display 4 | 0, 6081.9, 412, 307 | 0, 6081.9, 412, 19 | 0, 6100.9, 412, 288 |
| 412 | article | native card 5 | 0, 6738.9, 412, 99 | 119, 6751.9, 59.4, 22 | — |
| 412 | article | native card 6 | 0, 7045.9, 412, 99 | 119, 7058.9, 59.4, 22 | — |
| 412 | article | display 7 | 0, 7699.9, 412, 431 | 0, 7699.9, 412, 19 | 0, 7718.9, 412, 412 |
| 430 | home | display 1 | 0, 918.7, 430, 449 | 0, 918.7, 430, 19 | — |
| 430 | home | native card 2 | 0, 2123.3, 430, 95.3 | 12, 2136.3, 59.4, 22 | — |
| 430 | home | display 3 | 0, 3368.5, 430, 449 | 0, 3368.5, 430, 19 | 0, 3387.5, 430, 430 |
| 430 | home | display 4 | 0, 9450.8, 430, 449 | 0, 9450.8, 430, 19 | 0, 9469.8, 430, 430 |
| 430 | home | native card 5 | 0, 10181.8, 430, 99 | 119, 10194.8, 59.4, 22 | — |
| 430 | home | native card 6 | 0, 10488.8, 430, 99 | 119, 10501.8, 59.4, 22 | — |
| 430 | category | native card 1 | 0, 1109.9, 430, 121 | 119, 1122.9, 59.4, 22 | — |
| 430 | category | display 2 | 0, 2059.8, 430, 449 | 0, 2059.8, 430, 19 | 0, 2078.8, 430, 430 |
| 430 | article | display 1 | 0, 1066, 430, 592.3 | 0, 1066, 430, 19 | — |
| 430 | article | display 2 | 0, 2790.3, 430, 449 | 0, 2790.3, 430, 19 | 0, 2809.3, 430, 430 |
| 430 | article | display 3 | 0, 4538.3, 430, 449 | 0, 4538.3, 430, 19 | 0, 4557.3, 430, 430 |
| 430 | article | display 4 | 0, 6164.3, 430, 310 | 0, 6164.3, 430, 19 | 0, 6183.3, 430, 291 |
| 430 | article | native card 5 | 0, 6802.3, 430, 121 | 119, 6815.3, 59.4, 22 | — |
| 430 | article | native card 6 | 0, 7131.3, 430, 99 | 119, 7144.3, 59.4, 22 | — |
| 430 | article | display 7 | 0, 7758.2, 430, 449 | 0, 7758.2, 430, 19 | 0, 7777.2, 430, 430 |

## Adjacent spacing in separate fresh loads

The same page state supplies each slot and nearest earlier/later ARTICLE boxes. Gaps are vertical and can be affected by nested or related articles; no inference of horizontal separation is made. A dash means no qualifying article was found. A slot absent in this load may appear in the progressive walk above.

| Width | Page | Type/order | Outer x,y,w,h | Earlier articles | Previous / next gap, px |
|---:|---|---|---|---:|---|
| 360 | home | display 1 | 0, 916, 360, 379 | 4 | 48 / 24 |
| 360 | home | native 2 | 0, 2117.9, 360, 109 | 11 | 0.09999999999999432 / 0 |
| 360 | home | display 3 | 0, 3372.4, 360, 379 | 13 | 1042.5 / 6328.9 |
| 360 | home | display 4 | 0, 9658.3, 360, 379 | 13 | 7328.4 / 43 |
| 360 | home | native 5 | 0, 10309.3, 360, 121 | 15 | 0 / 0 |
| 360 | home | native 6 | 0, 10682.3, 360, 99 | 18 | 0 / 0 |
| 360 | category | display 1 | 0, 2125.5, 360, 379 | 12 | 95 / 0 |
| 360 | article | display 1 | 0, 1075.8, 360, 379 | 0 | — / 24 |
| 360 | article | display 2 | 0, 2770.8, 360, 379 | 0 | — / 3679 |
| 360 | article | display 3 | 30, 4659.8, 300, 319 | 0 | — / 1850 |
| 360 | article | display 4 | 0, 6388.8, 360, 297 | 1 | 108 / 143 |
| 360 | article | native 5 | 0, 7035.8, 360, 121 | 3 | 0 / 0 |
| 360 | article | native 6 | 0, 7408.8, 360, 121 | 6 | 0 / 0 |
| 360 | article | display 7 | 0, 8150.8, 360, 379 | 11 | 95 / -9.094947017729282e-13 |
| 375 | home | display 1 | 0, 926, 375, 394 | 4 | 48 / 24 |
| 375 | home | native 2 | 0, 2127.8, 375, 95.3 | 11 | 8.526512829121202e-14 / 51.99999999999973 |
| 375 | home | display 3 | 0, 3409.1, 375, 394 | 13 | 1031 / 6222.1 |
| 375 | home | display 4 | 0, 9588.2, 375, 394 | 13 | 7210.1 / 43 |
| 375 | home | native 5 | 0, 10232.2, 375, 99 | 15 | 0 / 0 |
| 375 | home | native 6 | 0, 10583.2, 375, 121 | 18 | 0 / 0 |
| 375 | category | native 1 | 0, 1102.9, 375, 121 | 4 | 1.1368683772161603e-13 / 0 |
| 375 | category | display 2 | 0, 2101.9, 375, 394 | 12 | 95 / 0 |
| 375 | article | display 1 | 0, 1064.2, 375, 394 | 0 | — / 24 |
| 375 | article | display 2 | 0, 2693.2, 375, 394 | 0 | — / 3654 |
| 375 | article | display 3 | 0, 4597.2, 375, 394 | 0 | — / 1750 |
| 375 | article | display 4 | 0, 6298.2, 375, 300 | 1 | 86 / 143 |
| 375 | article | native 5 | 0, 6970.2, 375, 121 | 3 | 0 / 0 |
| 375 | article | native 6 | 0, 7365.2, 375, 99 | 6 | 0 / 0 |
| 375 | article | display 7 | 0, 8063.2, 375, 394 | 11 | 95 / 9.094947017729282e-13 |
| 390 | home | display 1 | 0, 914, 390, 409 | 4 | 48 / 24 |
| 390 | home | native 2 | 0, 2130.8, 390, 109 | 11 | 8.526512829121202e-14 / 0 |
| 390 | home | display 3 | 0, 3367.1, 390, 409 | 13 | 1039.3999999999996 / 6057.1 |
| 390 | home | display 4 | 0, 9381.2, 390, 409 | 13 | 7053.500000000001 / 43 |
| 390 | home | native 5 | 0, 10018.2, 390, 99 | 15 | 0 / 0 |
| 390 | home | native 6 | 0, 10347.2, 390, 121 | 18 | 0 / 0 |
| 390 | category | native 1 | 0, 1111.4, 390, 121 | 4 | 1.1368683772161603e-13 / 0 |
| 390 | category | display 2 | 0, 2088.4, 390, 409 | 12 | 95 / 0 |
| 390 | article | display 1 | 0, 1043.6, 390, 409 | 0 | — / 24 |
| 390 | article | display 2 | 0, 2633.6, 390, 409 | 0 | — / 3515.0000000000005 |
| 390 | article | display 3 | 0, 4449.6, 390, 409 | 0 | — / 1699 |
| 390 | article | display 4 | 0, 6111.6, 390, 303 | 1 | 86 / 143 |
| 390 | article | native 5 | 0, 6764.6, 390, 121 | 3 | 0 / 0 |
| 390 | article | native 6 | 0, 7137.6, 390, 99 | 6 | 0 / 0 |
| 390 | article | display 7 | 0, 7747.6, 390, 409 | 11 | 95 / 0 |
| 412 | home | display 1 | 0, 906.7, 412, 431 | 4 | 48 / 24 |
| 412 | home | native 2 | 0, 2108.4, 412, 95.3 | 11 | 8.526512829121202e-14 / 7601.599999999999 |
| 412 | home | display 3 | 0, 3343.4, 412, 431 | 13 | 1051.8000000000002 / 6030.9 |
| 412 | home | display 4 | 0, 9331.3, 412, 431 | 13 | 7039.7 / 43 |
| 412 | home | native 5 | 0, 10034.3, 412, 99 | 15 | 0 / 0 |
| 412 | home | native 6 | 0, 10363.3, 412, 121 | 18 | 0 / 0 |
| 412 | category | native 1 | 0, 1099.8, 412, 121 | 4 | 0 / 0 |
| 412 | category | display 2 | 0, 2071.7, 412, 431 | 12 | 94.99999999999977 / 0 |
| 412 | article | display 1 | 0, 1055.9, 412, 568.3 | 0 | — / 24 |
| 412 | article | display 2 | 0, 2805.2, 412, 431 | 0 | — / 3433 |
| 412 | article | display 3 | 0, 4589.2, 412, 431 | 0 | — / 1649 |
| 412 | article | display 4 | 0, 6219.2, 412, 307 | 1 | 86 / 143 |
| 412 | article | native 5 | 0, 6876.2, 412, 121 | 3 | 0 / 0 |
| 412 | article | native 6 | 0, 7205.2, 412, 99 | 6 | 0 / 0 |
| 412 | article | display 7 | 0, 7859.2, 412, 431 | 11 | 95 / 9.094947017729282e-13 |
| 430 | home | display 1 | 0, 918.7, 430, 449 | 4 | 48 / 24 |
| 430 | home | native 2 | 0, 2123.3, 430, 95.3 | 11 | 8.526512829121202e-14 / 0.09999999999963904 |
| 430 | home | display 3 | 0, 3368.5, 430, 449 | 13 | 1061.9 / 6071.299999999999 |
| 430 | home | display 4 | 0, 9396.8, 430, 449 | 13 | 7090.2 / 43 |
| 430 | home | native 5 | 0, 10095.8, 430, 99 | 15 | 0 / 0 |
| 430 | home | native 6 | 0, 10424.8, 430, 121 | 18 | 0 / 0 |
| 430 | category | native 1 | 0, 1109.9, 430, 121 | 4 | 1.1368683772161603e-13 / 0 |
| 430 | category | display 2 | 0, 2059.8, 430, 449 | 12 | 95.00000000000023 / 0 |
| 430 | article | display 1 | 0, 1066, 430, 449 | 0 | — / 24 |
| 430 | article | display 2 | 0, 2647, 430, 449 | 0 | — / 3378 |
| 430 | article | display 3 | 0, 4395, 430, 449 | 0 | — / 1630 |
| 430 | article | display 4 | 0, 6021, 430, 310 | 1 | 86 / 143 |
| 430 | article | native 5 | 0, 6681, 430, 99 | 3 | 0 / 0 |
| 430 | article | native 6 | 0, 6966, 430, 95.3 | 6 | 0 / 1.8474111129762605e-13 |
| 430 | article | display 7 | 0, 7594.3, 430, 449 | 11 | 95 / 0 |

## Slot structure and spacing measured in the final geometry visit

The three mobile pages were measured in fresh contexts with a common consent choice. CSS pixels. The table includes the partner recommendation slot identified during visual review. **Local row** is the one-based index among visible siblings in the same layout group, including headings or controls when present. **Gaps** are the preceding and following sibling edge distances in that group. For outer-group edges the table uses a structurally adjacent component where measured. A dash means the slot sits at an edge of its group and no paired component was recorded. Full boxes, padding, content styles and measured neighbors appear in [component-measurements.json](component-measurements.json).

| Width | Page | Page order and format | Outer x,y,w,h | Inner body or image | Outer slot / label padding | Local row | Before / after, px |
|---:|---|---|---|---|---|---:|---|
| 360 | home | 1 display | 0, 894, 360, 379 | 0, 913, 360, 360 | 0px / 0px 6px 4px | 1 | 48 / 24 |
| 360 | home | 2 editorial-native | 0, 2088.9, 360, 109 | 253, 2101.9, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 360 | home | 3 display | 0, 3328.4, 360, 379 | 0, 3347.4, 360, 360 | 0px / 0px 6px 4px | 6 | 40 / 0 |
| 360 | home | 4 display | 0, 9592.3, 360, 379 | 0, 9611.3, 360, 360 | 0px / 0px 6px 4px | 8 | 28 / 0 |
| 360 | home | 5 editorial-native | 0, 10265.3, 360, 121 | 12, 10278.3, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 360 | home | 6 editorial-native | 0, 10660.3, 360, 121 | 12, 10673.3, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 360 | home | 7 partner-native | 0, 11776.3, 360, 108 | 12, 11776.3, 119.3, 67.1 | 0px 0px 12px / 3px 6px | 2 | 12 / 12 |
| 360 | category | 1 editorial-native | 0, 1116.5, 360, 121 | 12, 1129.5, 95, 63.3 | 12px / 3px 6px | 3 | 0 / 0 |
| 360 | category | 2 display | 0, 2093.5, 360, 379 | 0, 2112.5, 360, 360 | 0px / 0px 6px 4px | 1 | 24 / 32 |
| 360 | category | 3 partner-native | 0, 3540.5, 360, 143 | 12, 3553.5, 119.3, 67.1 | 12px 0px / 3px 6px | 1 | — / 12 |
| 360 | article | 1 display | 0, 1075.8, 360, 379 | 0, 1094.8, 360, 360 | 0px / 0px 6px 4px | 3 | 24 / 24 |
| 360 | article | 2 display | 0, 2770.8, 360, 379 | 0, 2789.8, 360, 360 | 0px / 0px 6px 4px | 8 | 24 / 32 |
| 360 | article | 3 display | 0, 4659.8, 360, 379 | 0, 4678.8, 360, 360 | 0px / 0px 6px 4px | 17 | 24 / 32 |
| 360 | article | 4 display | 0, 6448.8, 360, 297 | 0, 6467.8, 360, 278 | 0px / 0px 6px 4px | 2 | 40 / 32 |
| 360 | article | 5 editorial-native | 0, 7117.8, 360, 121 | 12, 7130.8, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 360 | article | 6 editorial-native | 0, 7468.8, 360, 121 | 12, 7481.8, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 360 | article | 7 display | 0, 8210.8, 360, 379 | 0, 8229.8, 360, 360 | 0px / 0px 6px 4px | 1 | 24 / 0 |
| 360 | article | 8 partner-native | 0, 10140, 360, 108 | 12, 10140, 119.3, 67.1 | 0px 0px 12px / 3px 6px | 4 | 12 / — |
| 375 | home | 1 display | 0, 904, 375, 394 | 0, 923, 375, 375 | 0px / 0px 6px 4px | 1 | 48 / 24 |
| 375 | home | 2 editorial-native | 0, 2098.9, 375, 95.3 | 268, 2111.9, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 375 | home | 3 display | 0, 3313.1, 375, 394 | 0, 3332.1, 375, 375 | 0px / 0px 6px 4px | 6 | 40 / 0 |
| 375 | home | 4 display | 0, 9568.2, 375, 394 | 0, 9587.2, 375, 375 | 0px / 0px 6px 4px | 8 | 28 / 0 |
| 375 | home | 5 editorial-native | 0, 10256.2, 375, 99 | 12, 10269.2, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 375 | home | 6 editorial-native | 0, 10585.2, 375, 121 | 12, 10598.2, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 375 | home | 7 partner-native | 0, 11524.2, 375, 121 | 12, 11537.2, 125.3, 70.5 | 12px 0px / 3px 6px | 1 | — / 12 |
| 375 | category | 1 editorial-native | 0, 1124.9, 375, 121 | 12, 1137.9, 95, 63.3 | 12px / 3px 6px | 3 | 0 / 0 |
| 375 | category | 2 display | 0, 2101.9, 375, 394 | 0, 2120.9, 375, 375 | 0px / 0px 6px 4px | 1 | 24 / 32 |
| 375 | category | 3 partner-native | 0, 3728.9, 375, 108 | 12, 3728.9, 125.3, 70.5 | 0px 0px 12px / 3px 6px | 2 | 12 / 12 |
| 375 | article | 1 display | 0, 1064.2, 375, 394 | 0, 1083.2, 375, 375 | 0px / 0px 6px 4px | 3 | 24 / 24 |
| 375 | article | 2 display | 0, 2693.2, 375, 394 | 0, 2712.2, 375, 375 | 0px / 0px 6px 4px | 8 | 24 / 32 |
| 375 | article | 3 display | 0, 4597.2, 375, 394 | 0, 4616.2, 375, 375 | 0px / 0px 6px 4px | 17 | 24 / 32 |
| 375 | article | 4 display | 0, 6298.2, 375, 300 | 0, 6317.2, 375, 281 | 0px / 0px 6px 4px | 2 | 40 / 32 |
| 375 | article | 5 editorial-native | 0, 6948.2, 375, 121 | 12, 6961.2, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 375 | article | 6 editorial-native | 0, 7321.2, 375, 99 | 12, 7334.2, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 375 | article | 7 display | 0, 8019.2, 375, 394 | 0, 8038.2, 375, 375 | 0px / 0px 6px 4px | 1 | 24 / 0 |
| 375 | article | 8 partner-native | 0, 9787.4, 375, 108 | 12, 9787.4, 125.3, 70.5 | 0px 0px 12px / 3px 6px | 3 | 12 / 12 |
| 390 | home | 1 display | 0, 892, 390, 409 | 0, 911, 390, 390 | 0px / 0px 6px 4px | 1 | 48 / 24 |
| 390 | home | 2 editorial-native | 0, 2101.9, 390, 109 | 283, 2114.9, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 390 | home | 3 display | 0, 3338.2, 390, 409 | 0, 3357.2, 390, 390 | 0px / 0px 6px 4px | 6 | 40 / 0 |
| 390 | home | 4 display | 0, 9396.3, 390, 409 | 0, 9415.3, 390, 390 | 0px / 0px 6px 4px | 8 | 28 / 0 |
| 390 | home | 5 editorial-native | 0, 10055.3, 390, 99 | 12, 10068.3, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 390 | home | 6 editorial-native | 0, 10362.3, 390, 121 | 12, 10375.3, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 390 | home | 7 partner-native | 0, 11257.3, 390, 121 | 12, 11270.3, 131.3, 73.9 | 12px 0px / 3px 6px | 1 | — / 12 |
| 390 | category | 1 editorial-native | 0, 1111.4, 390, 121 | 12, 1124.4, 95, 63.3 | 12px / 3px 6px | 3 | 0 / 0 |
| 390 | category | 2 display | 0, 2066.4, 390, 409 | 0, 2085.4, 390, 390 | 0px / 0px 6px 4px | 1 | 24 / 32 |
| 390 | category | 3 partner-native | 0, 3958.4, 390, 108 | 12, 3958.4, 131.3, 73.9 | 0px 0px 12px / 3px 6px | 4 | 12 / — |
| 390 | article | 1 display | 0, 1043.6, 390, 539 | 0, 1062.6, 390, 520 | 0px / 0px 6px 4px | 3 | 24 / 23.9 |
| 390 | article | 2 display | 0, 2763.5, 390, 409 | 0, 2782.5, 390, 390 | 0px / 0px 6px 4px | 8 | 24 / 32 |
| 390 | article | 3 display | 0, 4579.5, 390, 409 | 0, 4598.5, 390, 390 | 0px / 0px 6px 4px | 17 | 24 / 32 |
| 390 | article | 4 display | 0, 6241.5, 390, 303 | 0, 6260.5, 390, 284 | 0px / 0px 6px 4px | 2 | 40 / 32 |
| 390 | article | 5 editorial-native | 0, 6894.5, 390, 121 | 12, 6907.5, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 390 | article | 6 editorial-native | 0, 7267.5, 390, 99 | 12, 7280.5, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 390 | article | 7 display | 0, 7899.5, 390, 409 | 0, 7918.5, 390, 390 | 0px / 0px 6px 4px | 1 | 24 / 0 |
| 390 | article | 8 partner-native | 0, 9572.7, 390, 108 | 12, 9572.7, 131.3, 73.9 | 0px 0px 12px / 3px 6px | 2 | 12 / 12 |
| 412 | home | 1 display | 0, 884.7, 412, 431 | 0, 903.7, 412, 412 | 0px / 0px 6px 4px | 1 | 48 / 24 |
| 412 | home | 2 editorial-native | 0, 2101.5, 412, 95.3 | 305, 2114.5, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 412 | home | 3 display | 0, 3336.5, 412, 431 | 0, 3355.5, 412, 412 | 0px / 0px 6px 4px | 6 | 40 / 0 |
| 412 | home | 4 display | 0, 9365.3, 412, 431 | 0, 9384.3, 412, 412 | 0px / 0px 6px 4px | 8 | 28 / 0 |
| 412 | home | 5 editorial-native | 0, 10046.3, 412, 99 | 12, 10059.3, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 412 | home | 6 editorial-native | 0, 10375.3, 412, 121 | 12, 10388.3, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 412 | home | 7 partner-native | 0, 11292.3, 412, 121 | 12, 11305.3, 140.2, 78.9 | 12px 0px / 3px 6px | 1 | — / 12 |
| 412 | category | 1 editorial-native | 0, 1099.8, 412, 121 | 12, 1112.8, 95, 63.3 | 12px / 3px 6px | 3 | 0 / 0 |
| 412 | category | 2 display | 0, 2049.7, 412, 431 | 0, 2068.7, 412, 412 | 0px / 0px 6px 4px | 1 | 24 / 32 |
| 412 | category | 3 partner-native | 0, 3716.3, 412, 108 | 12, 3716.3, 140.2, 78.9 | 0px 0px 12px / 3px 6px | 2 | 12 / 12 |
| 412 | article | 1 display | 0, 1055.9, 412, 431 | 0, 1074.9, 412, 412 | 0px / 0px 6px 4px | 3 | 24 / 24 |
| 412 | article | 2 display | 0, 2667.9, 412, 431 | 0, 2686.9, 412, 412 | 0px / 0px 6px 4px | 8 | 24 / 32 |
| 412 | article | 3 display | 0, 4451.9, 412, 431 | 0, 4470.9, 412, 412 | 0px / 0px 6px 4px | 17 | 24 / 32 |
| 412 | article | 4 display | 0, 6081.9, 412, 307 | 0, 6100.9, 412, 288 | 0px / 0px 6px 4px | 2 | 40 / 32 |
| 412 | article | 5 editorial-native | 0, 6738.9, 412, 99 | 12, 6751.9, 95, 63.3 | 12px / 3px 6px | 4 | 0 / 0 |
| 412 | article | 6 editorial-native | 0, 7045.9, 412, 99 | 12, 7058.9, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 412 | article | 7 display | 0, 7677.9, 412, 431 | 0, 7696.9, 412, 412 | 0px / 0px 6px 4px | 1 | 24 / 0 |
| 412 | article | 8 partner-native | 0, 9485.7, 412, 108 | 12, 9485.7, 140.2, 78.9 | 0px 0px 12px / 3px 6px | 3 | 12 / 12 |
| 430 | home | 1 display | 0, 896.7, 430, 449 | 0, 915.7, 430, 430 | 0px / 0px 6px 4px | 1 | 48 / 24 |
| 430 | home | 2 editorial-native | 0, 2116.4, 430, 95.3 | 323, 2129.4, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 430 | home | 3 display | 0, 3361.5, 430, 449 | 0, 3380.5, 430, 430 | 0px / 0px 6px 4px | 6 | 40 / 0 |
| 430 | home | 4 display | 0, 9433.9, 430, 449 | 0, 9452.9, 430, 430 | 0px / 0px 6px 4px | 8 | 28.1 / 0 |
| 430 | home | 5 editorial-native | 0, 10461.9, 430, 121 | 12, 10474.9, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 430 | home | 6 partner-native | 0, 11356.9, 430, 121 | 12, 11369.9, 147.5, 82.9 | 12px 0px / 3px 6px | 1 | — / 12 |
| 430 | category | 1 editorial-native | 0, 1109.9, 430, 121 | 12, 1122.9, 95, 63.3 | 12px / 3px 6px | 3 | 0 / 0 |
| 430 | category | 2 display | 0, 2059.8, 430, 449 | 0, 2078.8, 430, 430 | 0px / 0px 6px 4px | 1 | 24 / 32 |
| 430 | category | 3 partner-native | 0, 3601.5, 430, 121 | 12, 3614.5, 147.5, 82.9 | 12px 0px / 3px 6px | 1 | — / 12 |
| 430 | article | 1 display | 0, 1066, 430, 449 | 0, 1085, 430, 430 | 0px / 0px 6px 4px | 3 | 24 / 24 |
| 430 | article | 2 display | 0, 2647, 430, 449 | 0, 2666, 430, 430 | 0px / 0px 6px 4px | 8 | 24 / 32 |
| 430 | article | 3 display | 0, 4395, 430, 449 | 0, 4414, 430, 430 | 0px / 0px 6px 4px | 17 | 24 / 32 |
| 430 | article | 4 display | 0, 6021, 430, 310 | 0, 6040, 430, 291 | 0px / 0px 6px 4px | 2 | 40 / 32 |
| 430 | article | 5 editorial-native | 0, 6961.2, 430, 99 | 12, 6974.2, 95, 63.3 | 12px / 3px 6px | 7 | 0 / 0 |
| 430 | article | 6 display | 0, 7571.2, 430, 449 | 0, 7590.2, 430, 430 | 0px / 0px 6px 4px | 1 | 24 / 0 |
| 430 | article | 7 partner-native | 0, 9134, 430, 121 | 12, 9147, 147.5, 82.9 | 12px 0px / 3px 6px | 1 | — / 12 |
