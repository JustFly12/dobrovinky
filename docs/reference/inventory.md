# Fresh reference component inventory — 2026-11-28

All numbers are CSS pixels. Page boxes use `[x,y,width,height]` in document coordinates, with iframe-local coordinates for embedded items. [Named component measurements and tokens](component-measurements.json) provide the matching boxes, font stack, size, line height, weight, foreground, fill, padding, margins and per-side borders where captured. [The base spec](spec.json) holds the original browser observations. The viewport is 844px high. Text wraps and ad delivery change absolute row heights and offsets between visits.

## Screenshot checklist

The five original mobile screenshot sets were visually reviewed from top to bottom for the home, category and article, alongside the initial menu at each width. The menu was also expanded and its bottom viewed in fresh mobile runs. At 768 and 1280, the review included the first view and representative deeper crops showing how the desktop identity rearranges story cards, category sections, article actions and advertising.

The mobile columns give the target widths covered by the named rows. A component type is a distinct layout or control, represented by a measured instance where captions, article copy, links or rows repeat. Common rows apply to all three pages unless indicated.

| Page | Type seen in the screenshots | Named evidence | Mobile widths, CSS px |
|---|---|---|---|
| All | Fixed header, menu trigger and icon, brand box, portal link, sign-in action | `header`, `menuButton`, `menuIcon`, `wordmark`, `portalLink`, `signIn` | 360, 375, 390, 412, 430 |
| Home, article | Horizontally clipped top strip, fuel label/price/change and adjacent illustrated topic tiles with the first tile's white caption | `topEmbed`, then iframe-local `fuelCard`, `fuelLabel`, `fuelPrice`, `fuelChange`, `topicTile`, `nextTopicTile`, `topicLabel` | 360, 375, 390, 412, 430 |
| Category | Top promotional strip | Iframe `topEmbed` and local `promo`. Its content was absent in the original 412 screenshot and present in the fresh geometry visit. | 360, 375, 390, 412, 430 |
| All | Footer category navigation grid, legal links and copyright | `footerCategoryGrid`, `footerCategoryCell`, `footerCategoryLink`, `footerLegal`, `footerLegalLink`, `footerCopyright` | 360, 375, 390, 412, 430 |
| All | Footer topic columns, utility logo and centered topic groups | `footerTopics`, `footerNetworkWordmark`, `footerTopicColumnHeading`, `footerTopicColumnLink`, `footerTopicGroup`, `footerTopicGroupHeading`, `footerTopicGroupLink` | 360, 375, 390, 412, 430 |
| All | Partner recommendation cards, source labels, thumbnail or unloaded thumbnail box, paid variant | `partnerCard`, `partnerTitle`, `partnerImage`, `partnerSource`, and `partner-native` rows in [ad-slots.md](ad-slots.md) | 360, 375, 390, 412, 430 |
| Home | Lead headline, timestamp and full-bleed image; compact headline, timestamp and right thumbnail; circular opinion portrait | `leadStory`, `leadHeadline`, `leadImage`, `leadDate`, `compactStory`, `compactHeadline`, `compactThumbnail`, `compactDate`, `opinionPortrait` | 360, 375, 390, 412, 430 |
| Home, category, article feed | Inline red video marker within a story headline | `videoMarkerInk` in each page, measured from the rendered screenshot with the headline type metrics | 360, 375, 390, 412, 430 |
| Home | Live-news list, time, compact title/right thumbnail, inline native story and load-more control | `liveTimeline`, `liveTimelineHeading`, `liveTimelineTime`, `liveTimelineCard`, `liveTimelineTitle`, `liveTimelineImage`, `loadMore`, `loadMoreChevron`, editorial-native ad row | 360, 375, 390, 412, 430 |
| Home | Cartoon carousel, illustration, caption, author, visible comments icon/count, previous, next and index | `cartoon`, `cartoonTitle`, `cartoonIllustration`, `cartoonCaption`, `cartoonCredit`, `cartoonComments`, `cartoonPager`, `cartoonPrevious`, `cartoonNext`, `cartoonIndex` | 360, 375, 390, 412, 430 |
| Home | Poll with question, answers, bars, percentages, sign-in notice, total and source link | `poll`, `pollTitle`, `pollQuestion`, `pollChoiceLabel`, `pollBarTrack`, `pollBarFill`, `pollResultNumber`, `pollLogin`, `pollLoginLink`, `pollVoteCount`, `pollSource`, `pollSourceLink` | 360, 375, 390, 412, 430 |
| Home | Standard section rows, headings, compact lead, text links, topics, full-width feature treatment and sports partner label | `sectionModule`, `sectionHeading`, `sectionHeadingLink`, `sectionLead`, `sectionThumbnail`, `sectionSecondaryHeadline`, `sectionKeywords`, `sectionKeywordLink`, `featureSection`, `featureSectionHeading`, `featureSectionLead`, `featureSectionThumbnail`, `featureSectionSecondaryLink`, `sportsPartnerBadge` | 360, 375, 390, 412, 430 |
| Home, article | Suggested-story list heading, left thumbnail or placeholder, title, category and inline native inserts | `suggestedHeading`, `suggestedCard`, `suggestedThumbnail`, `suggestedTitle`, `suggestedCategory`, editorial-native ad rows | 360, 375, 390, 412, 430 |
| Category, article | Breadcrumbs, current item and follow treatment | `breadcrumb`, `breadcrumbTrack`, `breadcrumbLink`, `breadcrumbCurrent`, `followBlock`, `followControl`, `followerIcon`, `followerCount` | 360, 375, 390, 412, 430 |
| Category | Page heading and inset regional-links panel | `categoryTitle`, `regionPanel`, `regionTitle`, `regionLinks`, `regionLink` | 360, 375, 390, 412, 430 |
| Category | Image-first lead, left-thumbnail compact stories and inline native story | `categoryLead`, `categoryLeadHeadline`, `categoryLeadImage`, `categoryCompactStory`, `categoryCompactHeadline`, `categoryCompactThumbnail`, `leadDate`, `compactDate`, editorial-native ad row | 360, 375, 390, 412, 430 |
| Category, article | Load-more row and post-feed featured story, followed by compact stories and footer | `loadMore`, `loadMoreChevron`, `postFeedLead`, `postFeedLeadTitle`, `postFeedLeadImage`. Following compact stories use the measured right-thumbnail layout. | 360, 375, 390, 412, 430 |
| Article | Title, byline, avatar, audio play/duration, audio sign-in notice, eBook and comment count | `articleTitle`, `authorLink`, `authorAvatar`, `audioPlay`, `audioDuration`, `audioNotice`, `audioNoticeIcon`, `audioNoticeText`, `audioSignInLink`, `ebookAction`, `commentCountTop`, `commentIconTop`, `articleDate` | 360, 375, 390, 412, 430 |
| Article | Lead figure, image, caption, image info control, perex, body, links and subsection heading | `articleFigure`, `articleLeadImage`, `figureCaption`, `figureInfoControl`, `perex`, `bodyParagraph`, `articleBodyLink`, `articleSectionHeading` | 360, 375, 390, 412, 430 |
| Article | Inline related story and after-body discussion, share icons and related-topic links | `inlineRelatedCard`, `inlineRelatedHeadline`, `inlineRelatedImage`, `inlineRelatedCategory`, `socialRow`, `discussionLink`, `discussionCount`, `discussionIcon`, `facebookShare`, `xShare`, `relatedTopics`, `relatedTopicsLabel`, `relatedTopicLink` | 360, 375, 390, 412, 430 |
| Menu | Fixed panel, selected link, ordinary row, branch chevron/click target, expanded group and child link | `menu.initial` and `menu.expanded` include `panel`, `primaryList`, `selectedRow`, `selectedLink`, `linkRow`, `link`, `branchRow`, `branchButton`, `branchChevron`, `submenu`, `submenuRow`, `submenuLink` | 360, 375, 390, 412, 430 |
| All | Display reservations, inline editorial native variants and footer ad | [Ad-slot table](ad-slots.md), with labeled reservations and local spacing | 360, 375, 390, 412, 430 |

The image fields record the displayed ratio and CSS fit/position. Source image dimensions are present where loaded for the targeted check. The home lead uses a 3:2 box, category and article leads are about 16:9, regular compact images use about 3:2, and the opinion portrait is circular. The cartoon uses `contain`; the sampled editorial image elements generally report centered `fill`. These observations establish browser placement and presented proportions. Any upstream trimming of the source artwork is unknown.

### Pixel measurements for the comment control and topic caption

The measurements below are visible ink bounds from the original PNGs at DPR 1. Saturated-red pixels isolate the cartoon's visible comment icon and count. Near-white pixels isolate the first topic tile caption within the visually checked text region. The mode colors are `rgb(204, 0, 0)` and `rgb(250, 250, 250)`, respectively. The saved observations leave the comment hit area, caption element dimensions and their computed styles unknown. The JSON includes separate icon and count ink boxes, plus both document and iframe-local coordinates for each caption.

| Width | Cartoon comment icon and count, document box | Home caption, document box | Article caption, document box |
|---:|---|---|---|
| 360 | 301, 2743, 46, 14 | 220, 88, 98, 11 | 220, 88, 98, 11 |
| 375 | 316, 2761, 46, 14 | 220, 88, 98, 11 | 220, 88, 98, 11 |
| 390 | 331, 2743, 46, 14 | 220, 88, 98, 11 | 220, 88, 98, 11 |
| 412 | 353, 2734, 46, 14 | 220, 88, 98, 11 | 220, 88, 98, 11 |
| 430 | 371, 2759, 46, 14 | 220, 88, 98, 11 | 220, 88, 98, 11 |

## Original and progressive-walk samples

| Width | Page | Component | Box | Font, size/line, weight, color | Padding |
|---:|---|---|---|---|---|
| 360 | home | Site header | 0, 0, 360, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 360 | home | Main | 0, 124, 360, 13212.5 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 360 | home | Lead story | 0, 124, 360, 356 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px 0px 4px |
| 360 | home | Lead headline | 12, 136, 336, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 360 | home | Lead image | 0, 236, 360, 240 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 360 | home | Compact story | 0, 480, 360, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 360 | home | Compact headline | 12, 492, 229, 66 | Georgia, serif; 18px/22px; 400; rgb(0, 0, 102) | 0px |
| 360 | home | Compact image | 253, 492, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 360 | category | Site header | 0, 0, 360, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 360 | category | Main | 0, 278, 360, 4945.6 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 360 | category | Category heading | 12, 188, 336, 30 | Arial, sans-serif; 20px/30px; 700; rgb(128, 128, 128) | 0px |
| 360 | category | Category intro | 0, 278, 360, 216 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 360 | category | Lead story | 0, 518, 360, 378.5 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px 0px 12px |
| 360 | category | Lead headline | 12, 732.5, 336, 128 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 360 | category | Lead image | 0, 518, 360, 202.5 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 360 | category | Compact story | 0, 896.5, 360, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 360 | category | Compact image | 12, 909.5, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 360 | article | Site header | 0, 0, 360, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 360 | article | Main | 0, 188, 360, 10934.9 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 360 | article | Article headline | 12, 188, 336, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 0) | 0px |
| 360 | article | Article lead image | 0, 476, 360, 201.8 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 360 | article | Caption | 12, 685.8, 336, 60 | Arial, sans-serif; 14px/20px; 400; rgb(0, 0, 0) | 0px |
| 360 | article | Perex | 0, 761.8, 360, 290 | Georgia, serif; 19px/29px; 400; rgb(140, 35, 38) | 0px 12px |
| 360 | article | Body paragraph | 0, 1478.8, 360, 324 | Georgia, serif; 18px/27px; 400; rgb(0, 0, 0) | 0px 12px |
| 360 | menu | First menu link | 20, 86, 109.4, 18 | "Trivia Seznam", Helvetica, Arial, sans-serif; 16px/44px; 700; rgb(0, 0, 0) | 0px |
| 375 | home | Site header | 0, 0, 375, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 375 | home | Main | 0, 124, 375, 13098 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 375 | home | Lead story | 0, 124, 375, 366 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px 0px 4px |
| 375 | home | Lead headline | 12, 136, 351, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 375 | home | Lead image | 0, 236, 375, 250 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 375 | home | Compact story | 0, 490, 375, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 375 | home | Compact headline | 12, 502, 244, 66 | Georgia, serif; 18px/22px; 400; rgb(0, 0, 102) | 0px |
| 375 | home | Compact image | 268, 502, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 375 | category | Site header | 0, 0, 375, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 375 | category | Main | 0, 278, 375, 4826.1 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 375 | category | Category heading | 12, 188, 351, 30 | Arial, sans-serif; 20px/30px; 700; rgb(128, 128, 128) | 0px |
| 375 | category | Category intro | 0, 278, 375, 216 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 375 | category | Lead story | 0, 518, 375, 354.9 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px 0px 12px |
| 375 | category | Lead headline | 12, 740.9, 351, 96 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 375 | category | Lead image | 0, 518, 375, 210.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 375 | category | Compact story | 0, 872.9, 375, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 375 | category | Compact image | 12, 885.9, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 375 | article | Site header | 0, 0, 375, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 375 | article | Main | 0, 188, 375, 10742.3 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 375 | article | Article headline | 12, 188, 351, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 0) | 0px |
| 375 | article | Article lead image | 0, 476, 375, 210.2 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 375 | article | Caption | 12, 694.2, 351, 40 | Arial, sans-serif; 14px/20px; 400; rgb(0, 0, 0) | 0px |
| 375 | article | Perex | 0, 750.2, 375, 290 | Georgia, serif; 19px/29px; 400; rgb(140, 35, 38) | 0px 12px |
| 375 | article | Body paragraph | 0, 1482.2, 375, 324 | Georgia, serif; 18px/27px; 400; rgb(0, 0, 0) | 0px 12px |
| 375 | menu | First menu link | 20, 86, 109.4, 18 | "Trivia Seznam", Helvetica, Arial, sans-serif; 16px/44px; 700; rgb(0, 0, 0) | 0px |
| 390 | home | Site header | 0, 0, 390, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 390 | home | Main | 0, 124, 390, 12776.7 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 390 | home | Lead story | 0, 124, 390, 376 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px 0px 4px |
| 390 | home | Lead headline | 12, 136, 366, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 390 | home | Lead image | 0, 236, 390, 260 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 390 | home | Compact story | 0, 500, 390, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 390 | home | Compact headline | 12, 512, 259, 66 | Georgia, serif; 18px/22px; 400; rgb(0, 0, 102) | 0px |
| 390 | home | Compact image | 283, 512, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 390 | category | Site header | 0, 0, 390, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 390 | category | Main | 0, 278, 390, 4837.5 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 390 | category | Category heading | 12, 188, 366, 30 | Arial, sans-serif; 20px/30px; 700; rgb(128, 128, 128) | 0px |
| 390 | category | Category intro | 0, 278, 390, 216 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 390 | category | Lead story | 0, 518, 390, 363.4 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px 0px 12px |
| 390 | category | Lead headline | 12, 749.4, 366, 96 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 390 | category | Lead image | 0, 518, 390, 219.4 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 390 | category | Compact story | 0, 881.4, 390, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 390 | category | Compact image | 12, 894.4, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 390 | article | Site header | 0, 0, 390, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 390 | article | Main | 0, 188, 390, 10682.7 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 390 | article | Article headline | 12, 188, 366, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 0) | 0px |
| 390 | article | Article lead image | 0, 476, 390, 218.6 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 390 | article | Caption | 12, 702.6, 366, 40 | Arial, sans-serif; 14px/20px; 400; rgb(0, 0, 0) | 0px |
| 390 | article | Perex | 0, 758.6, 390, 261 | Georgia, serif; 19px/29px; 400; rgb(140, 35, 38) | 0px 12px |
| 390 | article | Body paragraph | 0, 1606.5, 390, 297 | Georgia, serif; 18px/27px; 400; rgb(0, 0, 0) | 0px 12px |
| 390 | menu | First menu link | 20, 86, 109.4, 18 | "Trivia Seznam", Helvetica, Arial, sans-serif; 16px/44px; 700; rgb(0, 0, 0) | 0px |
| 412 | home | Site header | 0, 0, 412, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 412 | home | Main | 0, 124, 412, 12740.5 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 412 | home | Lead story | 0, 124, 412, 390.7 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px 0px 4px |
| 412 | home | Lead headline | 12, 136, 388, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 412 | home | Lead image | 0, 236, 412, 274.7 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 412 | home | Compact story | 0, 514.7, 412, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 412 | home | Compact headline | 12, 526.7, 281, 66 | Georgia, serif; 18px/22px; 400; rgb(0, 0, 102) | 0px |
| 412 | home | Compact image | 305, 526.7, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 412 | category | Site header | 0, 0, 412, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 412 | category | Main | 0, 278, 412, 4753.3 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 412 | category | Category heading | 12, 188, 388, 30 | Arial, sans-serif; 20px/30px; 700; rgb(128, 128, 128) | 0px |
| 412 | category | Category intro | 0, 278, 412, 192 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 412 | category | Lead story | 0, 494, 412, 375.8 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px 0px 12px |
| 412 | category | Lead headline | 12, 737.8, 388, 96 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 412 | category | Lead image | 0, 494, 412, 231.8 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 412 | category | Compact story | 0, 869.8, 412, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 412 | category | Compact image | 12, 882.8, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 412 | article | Site header | 0, 0, 412, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 412 | article | Main | 0, 188, 412, 10686.9 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 412 | article | Article headline | 12, 188, 388, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 0) | 0px |
| 412 | article | Article lead image | 0, 476, 412, 230.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 412 | article | Caption | 12, 714.9, 388, 40 | Arial, sans-serif; 14px/20px; 400; rgb(0, 0, 0) | 0px |
| 412 | article | Perex | 0, 770.9, 412, 261 | Georgia, serif; 19px/29px; 400; rgb(140, 35, 38) | 0px 12px |
| 412 | article | Body paragraph | 0, 1648.2, 412, 297 | Georgia, serif; 18px/27px; 400; rgb(0, 0, 0) | 0px 12px |
| 412 | menu | First menu link | 20, 86, 109.4, 18 | "Trivia Seznam", Helvetica, Arial, sans-serif; 16px/44px; 700; rgb(0, 0, 0) | 0px |
| 430 | home | Site header | 0, 0, 430, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 430 | home | Main | 0, 124, 430, 12780 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 430 | home | Lead story | 0, 124, 430, 402.7 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px 0px 4px |
| 430 | home | Lead headline | 12, 136, 406, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 430 | home | Lead image | 0, 236, 430, 286.7 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 430 | home | Compact story | 0, 526.7, 430, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 430 | home | Compact headline | 12, 538.7, 299, 66 | Georgia, serif; 18px/22px; 400; rgb(0, 0, 102) | 0px |
| 430 | home | Compact image | 323, 538.7, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 430 | category | Site header | 0, 0, 430, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 430 | category | Main | 0, 278, 430, 4831.6 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 430 | category | Category heading | 12, 188, 406, 30 | Arial, sans-serif; 20px/30px; 700; rgb(128, 128, 128) | 0px |
| 430 | category | Category intro | 0, 278, 430, 192 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 430 | category | Lead story | 0, 494, 430, 385.9 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px 0px 12px |
| 430 | category | Lead headline | 12, 747.9, 406, 96 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 102) | 0px |
| 430 | category | Lead image | 0, 494, 430, 241.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 430 | category | Compact story | 0, 879.9, 430, 115 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 12px |
| 430 | category | Compact image | 12, 892.9, 95, 62.9 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 430 | article | Site header | 0, 0, 430, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 16px |
| 430 | article | Main | 0, 188, 430, 10647 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 430 | article | Article headline | 12, 188, 406, 64 | Georgia, serif; 24px/32px; 400; rgb(0, 0, 0) | 0px |
| 430 | article | Article lead image | 0, 476, 430, 241 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 430 | article | Caption | 12, 725, 406, 40 | Arial, sans-serif; 14px/20px; 400; rgb(0, 0, 0) | 0px |
| 430 | article | Perex | 0, 781, 430, 261 | Georgia, serif; 19px/29px; 400; rgb(140, 35, 38) | 0px 12px |
| 430 | article | Body paragraph | 0, 1682.3, 430, 270 | Georgia, serif; 18px/27px; 400; rgb(0, 0, 0) | 0px 12px |
| 430 | menu | First menu link | 20, 86, 109.4, 18 | "Trivia Seznam", Helvetica, Arial, sans-serif; 16px/44px; 700; rgb(0, 0, 0) | 0px |
| 768 | home | Site header | 0, 0, 768, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 31px 0px 16px |
| 768 | home | Main | 0, 368, 768, 10621 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 768 | home | Lead story | 16, 368, 736, 260 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 768 | home | Lead headline | 348, 368, 404, 120 | Georgia, serif; 34px/40px; 400; rgb(0, 0, 102) | 0px |
| 768 | home | Lead image | 16, 368, 320, 179 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 768 | home | Compact story | 16, 668, 218.7, 417.5 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 768 | home | Compact headline | 16, 825.5, 218.7, 72 | Georgia, serif; 20px/24px; 400; rgb(0, 0, 102) | 0px |
| 768 | home | Compact image | 16, 668, 218.7, 145.5 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 768 | category | Site header | 0, 0, 768, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 31px 0px 16px |
| 768 | category | Main | 0, 500, 768, 4984.6 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 768 | category | Category heading | 16, 398, 736, 34 | Arial, sans-serif; 28px/34px; 700; rgb(128, 128, 128) | 0px |
| 768 | category | Category intro | 0, 500, 768, 152 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 768 | category | Lead story | 16, 676, 736, 554 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px 0px 12px |
| 768 | category | Lead headline | 16, 1102, 736, 48 | Georgia, serif; 20px/24px; 400; rgb(0, 0, 102) | 0px |
| 768 | category | Lead image | 16, 676, 736, 414 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 768 | category | Compact story | 16, 1230, 736, 167 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 16px 0px |
| 768 | category | Compact image | 16, 1247, 200, 132.5 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 768 | article | Site header | 0, 0, 768, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 31px 0px 16px |
| 768 | article | Main | 0, 398, 768, 8387.7 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 768 | article | Article headline | 16, 398, 736, 96 | Georgia, serif; 40px/48px; 400; rgb(0, 0, 0) | 0px |
| 768 | article | Article lead image | 0, 839, 768, 431.1 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 768 | article | Caption | 16, 1278.1, 736, 20 | Arial, sans-serif; 14px/20px; 400; rgb(0, 0, 0) | 0px |
| 768 | article | Perex | 0, 670, 768, 145 | Georgia, serif; 19px/29px; 400; rgb(140, 35, 38) | 0px 16px |
| 768 | article | Body paragraph | 0, 1310.1, 768, 162 | Georgia, serif; 18px/27px; 400; rgb(0, 0, 0) | 0px 16px |
| 768 | menu | First menu link | 30, 77, 109.4, 18 | "Trivia Seznam", Helvetica, Arial, sans-serif; 16px/24px; 700; rgb(0, 0, 0) | 0px |
| 1280 | home | Site header | 0, 0, 1280, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 31px 0px 16px |
| 1280 | home | Main | 90, 503, 1100, 9935 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 1280 | home | Lead story | 132, 503, 1016, 224.4 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 1280 | home | Lead headline | 544, 503, 604, 80 | Georgia, serif; 34px/40px; 400; rgb(0, 0, 102) | 0px |
| 1280 | home | Lead image | 132, 503, 400, 224.4 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 1280 | home | Compact story | 132, 767.4, 312, 387.7 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 1280 | home | Compact headline | 132, 987, 312, 72 | Georgia, serif; 20px/24px; 400; rgb(0, 0, 102) | 0px |
| 1280 | home | Compact image | 132, 767.4, 312, 207.7 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 1280 | category | Site header | 0, 0, 1280, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 31px 0px 16px |
| 1280 | category | Main | 90, 635, 1100, 4261.6 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 1280 | category | Category heading | 132, 533, 1016, 34 | Arial, sans-serif; 28px/34px; 700; rgb(128, 128, 128) | 0px |
| 1280 | category | Category intro | 132, 635, 664, 152 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 1280 | category | Lead story | 132, 827, 664, 513.4 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px 0px 12px |
| 1280 | category | Lead headline | 132, 1212.4, 664, 48 | Georgia, serif; 20px/24px; 400; rgb(0, 0, 102) | 0px |
| 1280 | category | Lead image | 132, 827, 664, 373.4 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 1280 | category | Compact story | 132, 1340.4, 664, 167 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 16px 0px |
| 1280 | category | Compact image | 132, 1357.4, 200, 132.5 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 1280 | article | Site header | 0, 0, 1280, 56 | "Trivia Seznam", Helvetica, Arial, sans-serif; 14px/21px; 400; rgb(0, 0, 0) | 0px 31px 0px 16px |
| 1280 | article | Main | 90, 533, 1100, 7832.7 | Georgia, serif; 16px/24px; 400; rgb(0, 0, 0) | 0px |
| 1280 | article | Article headline | 132, 533, 664, 96 | Georgia, serif; 40px/48px; 400; rgb(0, 0, 0) | 0px |
| 1280 | article | Article lead image | 132, 974, 664, 372.5 | Georgia, serif; 16px/24px; 400; rgba(0, 0, 0, 0) | 0px |
| 1280 | article | Caption | 132, 1354.5, 664, 20 | Arial, sans-serif; 14px/20px; 400; rgb(0, 0, 0) | 0px |
| 1280 | article | Perex | 132, 805, 664, 145 | Georgia, serif; 19px/29px; 400; rgb(140, 35, 38) | 0px |
| 1280 | article | Body paragraph | 132, 1390.5, 664, 162 | Georgia, serif; 18px/27px; 400; rgb(0, 0, 0) | 0px 0px 0px 32px |
| 1280 | menu | First menu link | 30, 77, 109.4, 18 | "Trivia Seznam", Helvetica, Arial, sans-serif; 16px/24px; 700; rgb(0, 0, 0) | 0px |


## Coverage limits

This table lists major representative types. Full measurements include sections, buttons, headings, paragraphs, images, article elements and ad labels but not every visible `span` or decorative element. Timestamp, metadata, carousel controls, individual native-ad interiors, submenu-expanded states, focus and hover are not fully classified. Categories and article are one sample each.


## Progressive-walk supplemental measurements

Boxes are document coordinates in CSS px. Listed samples represent component types; see `walk-classified.json` for all observed instances.

| Width | Page | Type | Box x,y,w,h | Font size/line, weight, color | Notes |
|---:|---|---|---|---|---|
| 360 | home | Date/time | 12, 209, 62.7, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 360 | home | Section heading | 0, 1587, 360, 47 | 17px/26px, 700, rgb(128, 128, 128) | representative |
| 360 | home | Ticker iframe | 0, 60, 360, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 360 | home | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 360 | home | Native ad card | 0, 2117.9, 360, 109 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 12, 2130.9, 59.4, 22 |
| 360 | home | Native ad card | 0, 10405.3, 360, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10418.3, 59.4, 22 |
| 360 | home | Native ad card | 0, 10778.3, 360, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10791.3, 59.4, 22 |
| 360 | category | Date/time | 12, 869.5, 63.4, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 360 | category | Section heading | 16, 4257.6, 154.2, 20 | 14px/20px, 400, rgb(0, 0, 0) | representative |
| 360 | category | Ticker iframe | 0, 60, 360, 52 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 360 | category | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 360 | category | Native ad card | 0, 1126.5, 360, 143 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 1139.5, 59.4, 22 |
| 360 | article | Date/time | 12, 434, 129, 18 | 14px/18px, 400, rgb(0, 0, 0) | representative |
| 360 | article | Section heading | 0, 2385.8, 360, 24 | 20px/24px, 700, rgb(0, 0, 0) | representative |
| 360 | article | Ticker iframe | 0, 60, 360, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 360 | article | Share control | 75.7, 6387.8, 20, 20 | 16px/24px, 400, rgb(144, 144, 144) | ARIA/title match; other controls may lack labels |
| 360 | article | Native ad card | 0, 7095.8, 360, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 7108.8, 59.4, 22 |
| 360 | article | Native ad card | 0, 7468.8, 360, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 7481.8, 59.4, 22 |
| 375 | home | Date/time | 12, 209, 62.7, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 375 | home | Section heading | 0, 1612, 375, 47 | 17px/26px, 700, rgb(128, 128, 128) | representative |
| 375 | home | Ticker iframe | 0, 60, 375, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 375 | home | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 375 | home | Native ad card | 0, 2127.8, 375, 95.3 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 12, 2140.8, 59.4, 22 |
| 375 | home | Native ad card | 0, 10119.2, 375, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10132.2, 59.4, 22 |
| 375 | home | Native ad card | 0, 10448.2, 375, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10461.2, 59.4, 22 |
| 375 | category | Date/time | 12, 845.9, 63.4, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 375 | category | Section heading | 16, 4193.1, 161.2, 20 | 14px/20px, 400, rgb(0, 0, 0) | representative |
| 375 | category | Ticker iframe | 0, 60, 375, 52 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 375 | category | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 375 | category | Native ad card | 0, 1102.9, 375, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 1115.9, 59.4, 22 |
| 375 | article | Date/time | 12, 434, 129, 18 | 14px/18px, 400, rgb(0, 0, 0) | representative |
| 375 | article | Section heading | 0, 2335.2, 375, 24 | 20px/24px, 700, rgb(0, 0, 0) | representative |
| 375 | article | Ticker iframe | 0, 60, 375, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 375 | article | Share control | 313, 6237.2, 20, 20 | 16px/24px, 400, rgb(144, 144, 144) | ARIA/title match; other controls may lack labels |
| 375 | article | Native ad card | 0, 6970.2, 375, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 6983.2, 59.4, 22 |
| 375 | article | Native ad card | 0, 7343.2, 375, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 7356.2, 59.4, 22 |
| 390 | home | Date/time | 12, 209, 62.7, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 390 | home | Section heading | 0, 1615, 390, 47 | 17px/26px, 700, rgb(128, 128, 128) | representative |
| 390 | home | Ticker iframe | 0, 60, 390, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 390 | home | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 390 | home | Native ad card | 0, 2130.8, 390, 109 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 12, 2143.8, 59.4, 22 |
| 390 | home | Native ad card | 0, 10126.2, 390, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10139.2, 59.4, 22 |
| 390 | home | Native ad card | 0, 10455.2, 390, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10468.2, 59.4, 22 |
| 390 | category | Date/time | 12, 854.4, 63.4, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 390 | category | Section heading | 16, 4248.5, 168.3, 20 | 14px/20px, 400, rgb(0, 0, 0) | representative |
| 390 | category | Ticker iframe | 0, 60, 390, 52 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 390 | category | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 390 | category | Native ad card | 0, 1111.4, 390, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 1124.4, 59.4, 22 |
| 390 | article | Date/time | 12, 434, 129, 18 | 14px/18px, 400, rgb(0, 0, 0) | representative |
| 390 | article | Section heading | 0, 2302.6, 390, 24 | 20px/24px, 700, rgb(0, 0, 0) | representative |
| 390 | article | Ticker iframe | 0, 60, 390, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 390 | article | Share control | 328, 6050.6, 20, 20 | 16px/24px, 400, rgb(144, 144, 144) | ARIA/title match; other controls may lack labels |
| 390 | article | Native ad card | 0, 6786.6, 390, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 6799.6, 59.4, 22 |
| 390 | article | Native ad card | 0, 7115.6, 390, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 7128.6, 59.4, 22 |
| 412 | home | Date/time | 12, 209, 62.7, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 412 | home | Section heading | 0, 1607.7, 412, 47 | 17px/26px, 700, rgb(128, 128, 128) | representative |
| 412 | home | Ticker iframe | 0, 60, 412, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 412 | home | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 412 | home | Native ad card | 0, 2108.4, 412, 95.3 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 12, 2121.4, 59.4, 22 |
| 412 | home | Native ad card | 0, 10120.3, 412, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10133.3, 59.4, 22 |
| 412 | home | Native ad card | 0, 10449.3, 412, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10462.3, 59.4, 22 |
| 412 | category | Date/time | 12, 842.8, 63.4, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 412 | category | Section heading | 16, 4136.5, 178.6, 20 | 14px/20px, 400, rgb(0, 0, 0) | representative |
| 412 | category | Ticker iframe | 0, 60, 412, 52 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 412 | category | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 412 | category | Native ad card | 0, 1099.8, 412, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 1112.8, 59.4, 22 |
| 412 | article | Date/time | 12, 434, 129, 18 | 14px/18px, 400, rgb(0, 0, 0) | representative |
| 412 | article | Section heading | 0, 2336.9, 412, 24 | 20px/24px, 700, rgb(0, 0, 0) | representative |
| 412 | article | Ticker iframe | 0, 60, 412, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 412 | article | Share control | 350, 6020.9, 20, 20 | 16px/24px, 400, rgb(144, 144, 144) | ARIA/title match; other controls may lack labels |
| 412 | article | Native ad card | 0, 6738.9, 412, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 6751.9, 59.4, 22 |
| 412 | article | Native ad card | 0, 7045.9, 412, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 7058.9, 59.4, 22 |
| 430 | home | Date/time | 12, 209, 62.7, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 430 | home | Section heading | 0, 1637.7, 430, 47 | 17px/26px, 700, rgb(128, 128, 128) | representative |
| 430 | home | Ticker iframe | 0, 60, 430, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 430 | home | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 430 | home | Native ad card | 0, 2123.3, 430, 95.3 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 12, 2136.3, 59.4, 22 |
| 430 | home | Native ad card | 0, 10181.8, 430, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10194.8, 59.4, 22 |
| 430 | home | Native ad card | 0, 10488.8, 430, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 10501.8, 59.4, 22 |
| 430 | category | Date/time | 12, 852.9, 63.4, 14 | 12px/16px, 700, rgb(128, 128, 128) | representative |
| 430 | category | Section heading | 16, 4186.5, 187, 20 | 14px/20px, 400, rgb(0, 0, 0) | representative |
| 430 | category | Ticker iframe | 0, 60, 430, 52 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 430 | category | Share control | not found | — | ARIA/title match; other controls may lack labels |
| 430 | category | Native ad card | 0, 1109.9, 430, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 1122.9, 59.4, 22 |
| 430 | article | Date/time | 12, 434, 129, 18 | 14px/18px, 400, rgb(0, 0, 0) | representative |
| 430 | article | Section heading | 0, 2459.3, 430, 24 | 20px/24px, 700, rgb(0, 0, 0) | representative |
| 430 | article | Ticker iframe | 0, 60, 430, 82 | 16px/24px, 400, rgb(0, 0, 0) | embedded content geometry only |
| 430 | article | Share control | 368, 6103.3, 20, 20 | 16px/24px, 400, rgb(144, 144, 144) | ARIA/title match; other controls may lack labels |
| 430 | article | Native ad card | 0, 6802.3, 430, 121 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 6815.3, 59.4, 22 |
| 430 | article | Native ad card | 0, 7131.3, 430, 99 | 16px/24px, 400, rgb(0, 0, 0) | padding 12px; top 1px solid rgb(208, 208, 208); label 119, 7144.3, 59.4, 22 |


## Article author link

Fresh same-load measurements at each mobile width. Box is document x,y,w,h; a separate inspection identified the first visible article-header link as the author.

| Width | Box | Font | Color |
|---:|---|---|---|
| 360 | 68, 280, 87.2, 16 | Georgia, serif 14px/18px, 400 | rgb(0, 0, 102) |
| 375 | 68, 280, 87.2, 16 | Georgia, serif 14px/18px, 400 | rgb(0, 0, 102) |
| 390 | 68, 280, 87.2, 16 | Georgia, serif 14px/18px, 400 | rgb(0, 0, 102) |
| 412 | 68, 280, 87.2, 16 | Georgia, serif 14px/18px, 400 | rgb(0, 0, 102) |
| 430 | 68, 280, 87.2, 16 | Georgia, serif 14px/18px, 400 | rgb(0, 0, 102) |
