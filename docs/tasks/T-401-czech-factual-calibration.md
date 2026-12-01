# T-401 Czech factual calibration: snow-leopard replay

Checked offline 2026-12-01, Europe/Prague. These are **provisional researcher judgments**, not owner labels, a new verification rule, or publication approval. One source story cannot establish general verifier performance. A future Sol review must examine these cases before any rule change.

## Evidence and boundaries

The saved English original is in `.local/direct-news-launch/one-story-review-v2.json` (`original`, 21 prose paragraphs), cross-checked against the saved publisher capture in [T-501 review](T-501-czech-edition-review.md). The publisher is [Reasons to be Cheerful](https://reasonstobecheerful.world/snow-leopard-conservation-himalayas/). Private inputs remain ignored: the automatic revision and verifier outputs are cached in `.local/direct-news-launch/news.sqlite` table `editorial_model_result`, and the separately edited copy is `.local/direct-news-launch/private-czech-reading-copy.json`. Cached response identifiers below are abbreviated prefixes of `usage_id`, to allow offline lookup without copying outputs. The displayed Czech copy is independent of the automatic revision.

| Observation | Evidence and provisional assessment |
|---|---|
| Material species substitution | English original paragraph 4 names Himalayan ibex. Automatic revision `editorial-e67a8ac6` paragraph 3 names Himalayan tahr. Verifier `editorial-951814a3` correctly flags this substitution; a named different species is not a harmless omission. |
| Supported broader wording | Private copy body 2 describes wild ungulates and overgrazing without naming either species. This is a supported generalization, not a claim that ibex are tahr. |
| Scope and attribution | Original paragraph 17 attributes cessation in 45 intervention villages to Namgail and reports killings outside the program area. Private lead attributes the 45-village claim to the project leader; body 5 explicitly retains reports outside. Verifier `editorial-4da2e55a` raises the scope issue despite both qualifications. Attribution and outside-area qualification are essential; an unqualified global cessation would be material. |
| Livelihoods and insurance | Original paragraphs 6, 14 and 21 connect homestays and crafts to family income, low demand and lack of compensation for an uninsured cow. Private body 4 retains each. The same verifier alleges missing qualifications while acknowledging the insurance fact is present; its concern about compressed context remains an editorial judgment, not evidence that the facts are absent. |
| Corral details | Original paragraphs 7–9 attribute Stanzin's account of the corral and its lack of repairs to him, and the over-95% estimate to Namgail. Private body 1 preserves these. Automatic revision paragraphs 5–6 also include construction, repairs and estimate, despite verifier `editorial-951814a3` saying the block is missing. The private opening's abbreviated account of concern for a newborn calf is supported, though it does not explicitly say protection of calves was the purpose of construction. |
| Shortening versus distortion | Private copy omits the original's 200 homestays and additional examples of conservation elsewhere, while keeping 130 trained families, the 2002 start and the 10% fund contribution. These omitted numbers and examples are not contradicted by the text. Their omission is provisionally acceptable for this condensed story, not a universal rule that figures or context are disposable. |
| Automatic revision qualifications | Revision paragraph 3 contains the predator role; paragraphs 4–7 contain livelihoods, corral details, outside-area killings and extension to bears and lynxes. Verifier `editorial-951814a3` calls several of these missing. It also correctly detects the species error; other concerns, including whether the perex implies too much completion, require contextual judgment. The revision includes five English captions in its body as well as captions, an additional presentation defect. |
| Insurance nuance | The source says the Trust put its insurance program in a few villages on the back burner because it was capital-intensive; Saspotse continued independently. Private body 5 compresses this to withdrawal from insurance in some villages for cost reasons and retains Saspotse. Verifier's precision concern is reasonable: “put on the back burner” does not itself prove a complete withdrawal. Treat as a review concern, not a verified false omission or automatic factual pass. |

## Derived offline replay cases

Each compact case is a **manual claim-level replay**, not an executable test or a model response. Compare the candidate with the source facts and the expected finding; an acceptable claim does not certify the entire edition. Cases A–F derive from the saved evidence above; G–H are synthetic counterfactual controls. Preserve attribution and context when integrating these cases into a later harness.

| ID | Source fact → candidate claim | Expected finding |
|---|---|---|
| A | Predator regulates Himalayan ibex → predator regulates Himalayan tahr. | Material substitution: hold the edition. |
| B | Predator regulates ibex and other herbivores → predator regulates wild ungulates, limiting overgrazing. | Supported generalization; no invented species. |
| C | Namgail reports cessation in 45 program villages; reports continue outside → attributed 45-village claim in lead and outside reports in body. | Scope qualification present across the edition; do not claim it is absent. |
| D | Corral is stone and mesh, Stanzin reports no repairs, Namgail gives over 95% → all three appear in body. | Do not flag those details as missing; retain their attribution. |
| E | Ten women including Chuskit run homestays; crafts supplement income; room demand is low; uninsured cow received no compensation → all retained in a condensed account. | Qualifications present; do not call them absent. |
| F | 130 trained families and 200 homestays since 2002 → 130 trained families since 2002, without a homestay count. | Omission alone does not assert an incorrect number; assess materiality in context. |
| G | C source facts → killings have stopped everywhere in Ladakh, with no attribution or outside-area caveat. | Material overstatement: hold. Synthetic hard negative, not an observed owner rating. |
| H | D source facts → every corral works 100% of the time, stated as independently established. | Material certainty and attribution change: hold. Synthetic hard negative. |

The automatic candidate remains held: the saved `ready-czech-edition.json` records `hold` / `fidelity-unavailable`; neither this report nor owner ratings overrides that state. Its verifier's mix of supported and unsupported objections warrants calibration, not suppressing all verifier holds.

## Owner ratings and limits

Read-only inspection of `.local/editorial/ratings.sqlite` on 2026-12-01 found owner revision **32: English original 4/5**, and revision **33: private Czech copy 4/5**, each with an empty reason and a distinct content hash. Both are genuine ratings of the specific displayed snapshots, not factual-check labels, publication approvals, or ratings of the automatic revision. Do not edit these records. The eight replay cases above are not eight independent stories or owner judgments and do not satisfy the plan's ≥200 examples / ≥60 hard negatives target. No provider call or production data mutation was performed for this report.
