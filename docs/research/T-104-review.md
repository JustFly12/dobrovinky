# T-104 independent review

Reviewed 2026-11-28 from the saved package. The explicit feasibility acceptance criteria are met. Six Czech sites are assessed, with four yielding joke text and two documenting access limits. The available sample supports provisional format estimates. The 100-jokes-per-source scope remains partial. [Adopted task](../tasks/T-104.md) · [Source assessment](jokes.md)

## Important

- The plan asks for 100 sampled jokes per source. Alík and BestVtip reach that count with 144 and 114. Yin and ČSVD have 38 and 12, and Dikobraz and Pitevna have zero. The report states this limitation. Full sample scope remains open unless the hub records an explicit exception. T-106 can use the bounded feasibility figures. The four original-text inputs are ready for T-203 calibration, which still needs its own boundary cases and fit checks. The current figures establish neither a site-wide yield nor an approved rotation pool. [Adopted task](../tasks/T-104.md) · [Sample evidence](jokes.json) · [Calibration fixtures](joke-fixtures.json)

## Minor

- The Alík table says repeat IDs across pages were removed. The cached four pages contain 144 cards with 144 distinct IDs. The deduplication rule had no effect in this sample. BestVtip did have one repeat ID across 115 observed cards. This wording difference leaves all reported statistics intact. [Source assessment](jokes.md)

## Verification

| Source | Complete measured | Median code points | Range | Provisional format pass |
|---|---:|---:|---:|---:|
| Alík | 144 | 92 | 37–682 | 50 (34.7%) |
| Vtipy.yin.cz | 38 | 109 | 22–249 | 12 (31.6%) |
| BestVtip | 114 | 179 | 28–503 | 13 (11.4%) |
| ČSVD | 12 | 181 | 41–559 | 0 |

- An independent offline DOM extraction recovered the counts above and matched all 308 published metadata rows by observed item identifier, source page, code point length, hard-break flag and UTF-8 SHA-256. Yin had 44 cards, six of them linked excerpts. Python recomputed the 75 provisional format passes using a maximum of 220 code points and no hard breaks. The metadata file has no joke text fields. The cache is Git-ignored and the three repository-facing research files match the saved review-package hashes. [Machine-readable evidence](jokes.json)
- All four fixture texts exactly match their saved cards after the documented HTML normalization. Each hash matched its metadata row and each fixture traces to a separate source page. The two Yin fragment identifiers are ordinals created for the observations. The fixtures span 62–114 code points and 12–22 words. They provide ordinary calibration inputs only. [Calibration fixtures](joke-fixtures.json)
- The cached Dikobraz HTML shows the search form, and the saved robots file states a ten-second crawl delay. The Pitevna TLS error is reported in the handoff and there is no cached joke body from that source. Details of previous requests remain limited to the saved package. The qualitative family-suitability figures record one reviewer's convenience sample. The source counts do not establish how many jokes will pass T-204 and T-405. [Source assessment and retrieval notes](jokes.md)
