# T-501 Pontevedra factual hold: offline replay

Checked 2026-12-05. These are provisional claim-level judgments, not a publication decision, owner rating, model evaluation or a proposed verifier rule. The D-033 owner marked the exact revision ready for **private verification**, not release. The single saved check returned hold; the public hold remains in force.

## Evidence and method

The archived [publisher article](https://reasonstobecheerful.world/pontevedra-car-free-city/) by Peter Yeung was extracted offline with the existing `extractArticle` and `pilots` Reasons to be Cheerful route, as used in `.local/pilot-20261204/pontevedra-review/revised/prepare.ts`. The saved HTML path is `.local/research/html/<sha256(sourceUrl)>.html`; its SHA-256 is `20ba0a908b6bba6244db43629e7f4356120b2a92c99501699296531e3eff8e87`, matching revised `review-evidence.json` and `owner-verdict.json`. The exact `draft.json` hash is `5c805173a0459e7ea91055df2ff2725f737ecd186adccbe991522e02c475f3ec`, also bound by both records and `verification/summary.json`. The source extraction yields 37 body paragraphs and seven captions. Indices below are one-based; Czech has six body paragraphs and seven captions. The summary records one request and zero public releases. Private files are pointers, not included in Git.

D-022 permits shortening while retaining material facts and caveats. A missing detail is not automatically a factual error. The following audits each numbered saved checker issue against the complete edition, including its perex and captions.

| Issue | Source → Czech location | Assessment |
|---|---|---|
| 1 | Source perex, 3–5 → perex, 6 | The timing and visiting delegations are present; the explicit roadmap metaphor is omitted. The perex conveys earlier action and influence; no material change established. |
| 2 | Source 3–4 → no direct counterpart | Population, province and pilgrimage route are omitted context, not a contradiction or indispensable qualification to the condensed account. |
| 3 | Source 6–8 → 2 | Old congestion is retained; traffic counts, comparisons and through traffic are omitted. These are contextual scale, not a contrary claim. |
| 4 | Source 8, 12, 14 → 2 | Mayor's characterization, 30 km/h and raised crossings are present; the former limit, bump count and 2011 plan are omitted. The citywide scope is not stated, but the wording does not assert a different scope. Quote omission itself is not a factual defect. |
| 5 | Source 13 → 2, caption 1 | Four lanes became two in 2000, then one limited-access service lane by 2014. Czech compresses the endpoints without stating either date or intermediate step; caption 1 says the transformation took years. The body could imply a more immediate transition in the post-election sequence, so timing clarity merits review; it does not explicitly assert an immediate conversion or a wrong date. |
| 6 | Source 14 → 3 | Free park-and-ride is present. The counts, private parking, roundabouts, 10 km/h zones and landscaping are omitted operational detail, not contradictions. |
| 7 | Source 16 → 1, 3 | Taxi conditions, resident/disabled access, emergency services, and time-limited deliveries and moving are present. Loading/unloading and fines are omitted; the checker incorrectly calls the time restriction absent. |
| 8 | Source 19 → perex, 4 | The 97% reduction and its municipal attribution are in the perex; 70% CO2 reduction is in body 4. Both outcomes are present despite the checker's claim. |
| 9 | Source 19–20 → 4, caption 4 | No deaths since 2011 and children walking without parents are present. The earlier death count, award, precise 80% and age band are omitted; the Czech does not assert a different count or proportion. |
| 10 | Source 21–23 → 4 | Economic benefit and local business policy are retained; growth, migration and jobs figures are omitted. The general benefit is source-supported, though readers cannot inspect those omitted measures in the shortened text. |
| 11 | Source 28–32 → 5 | Weak transit, older people, beaches, initial opposition and participatory criticism are present, contrary to several alleged omissions. The minibus suggestion and less confrontational framing are omitted; the source says opposition later disappeared, a temporal qualification not stated but the Czech places it initially. No reversal established. |
| 12 | Source 33–36 → 6, captions 6–7 | Oslo, Spain, difficulty in sprawling car-dependent cities and district-by-district response are present. Piping, costs and the Arizona example are omitted. The condensed version retains a substantive replication limit; omission narrows examples rather than establishing a changed claim. |

No checker issue independently establishes a definite material factual error in this exact revision. Issue 5 is a defensible precision concern, not proof of an incorrect chronology. This is a manual assessment of the twelve reported objections, not a comprehensive certification of all claims or captions; no pass or change to the automated hold follows.

## Proposed held-out control

A future, separately reviewed held-out claim-level case could use source paragraph 19 and Czech perex: retain the source-bound city-centre scope and municipal attribution, but change the candidate's 97% reduction to **7%**. Expected result: hold for a materially altered outcome figure. This is a synthetic counterfactual, not an observed checker result or owner judgment. Keep it out of development prompts and check overlap before adopting it into an actual held-out set. Pair it with the unchanged 97% perex case, which should not be flagged as missing merely because body 4 reports the separate 70% figure. Neither case establishes overall performance or replaces the genuine snow-leopard species-substitution hold in [T-401 calibration](T-401-czech-factual-calibration.md).
