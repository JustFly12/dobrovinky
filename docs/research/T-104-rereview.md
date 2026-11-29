# T-104 sampling re-review

Reviewed 2026-11-28. **Accepted as bounded feasibility input for T-106.** Six source routes were assessed, and each of the four that yielded text now has at least 100 complete observations. The literal 100-per-source target remains unmet for two routes with documented access limitations. [Adopted task](../tasks/T-104.md) · [Initial review](T-104-review.md) · [Sampling handoff](../tasks/T-104-sampling-fix.md)

| Source | Complete observations | Provisional format passes |
|---|---:|---:|
| Alík | 144 | 50 |
| BestVtip | 114 | 13 |
| Vtipy.yin.cz | 102 | 22 |
| ČSVD | 100 | 4 |
| Dikobraz | 0 | Unmeasured |
| Pitevna | 0 | Unmeasured |
| **Total observed** | **460** | **89** |

- **Important sampling finding.** An independent offline Python DOM extraction matched all 152 additions by observed ID, listing or detail provenance, code-point length, hard-break flag, SHA-256 and provisional result. The Yin pages yielded 64 complete cards and 56 omitted linked excerpts. Each of the 88 additional ČSVD detail URLs appeared in its corresponding saved category listing, and extraction included both plain and classed paragraphs. All 308 previously reviewed rows compare equal to the saved baseline. The four-fixture file remains byte-identical with SHA-256 `2f75e8abc7d007334829a5860322aaeedc22a96d51528aa973e01557ee8400bb`. All rows contain metadata only and the provisional totals use the same limit of 220 code points without hard breaks. [Revised counts and scope](jokes.md) · [Observation rows](jokes.json)
- **Minor wording finding closed.** The report now records 144 Alík cards with 144 distinct IDs and attributes the single observed repeated ID to BestVtip's 115 cards and 114 distinct IDs. [Revised deduplication wording](jokes.md)
- The cache and structured log support 126 successful content responses across 30 Yin listings, eight ČSVD listings and 88 ČSVD details. The 128 structured entries plus the separately saved initial Yin robots 404 account for 129 HTTP requests, including three robots checks. The two robots entries in the structured log precede content. The author reports serial request starts at least 3.1 seconds apart and the fetch script enforces this interval. The saved log lacks request-start timestamps for independent timing verification. [Retrieval record](../tasks/T-104-sampling-fix.md)
- The previously saved Dikobraz page yielded a search form without results, and the prior attempt to reach Pitevna reported a TLS hostname mismatch. The second and final sampling retry left both at zero. These observations support the explicit feasibility acceptance for T-106 while leaving those routes' supply unmeasured. The convenience sample also leaves population yield, text-level deduplication, actual fit and editorial suitability open. Pool collection and suitability screening remain T-304 and T-405. [Access findings and sample limits](jokes.md)

This re-review used the saved records and made no network requests.
