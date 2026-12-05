# T-403 candidate factual-fidelity replay selection

Prepared offline 2026-12-05. This **provisional, manually assessed selection** covers two publisher stories. The offline diagnostic below reproduces its evidence bindings. Independent claim and grouping review is required before using the selection to evaluate verifier performance.

## Evidence bindings

These pointers refer to private, ignored files; no publisher body or raw model output is included here. Paragraph numbers are one-based and refer to the extraction or draft specified by each linked audit.

| Story group | Evidence checked locally on 2026-12-05 | Binding and lookup |
| --- | --- | --- |
| Snow leopard | [T-401 claim audit](T-401-czech-factual-calibration.md); `.local/direct-news-launch/one-story-review-v2.json` | File SHA-256 `36b4a004093ff5bb64021a47b3ed9ba3b9abb0b8f412c6acc35878e0fa752575`; original paragraph 4 and paragraphs 6–9, 14, 17, 21. |
| Snow leopard | `.local/direct-news-launch/news.sqlite`, table `editorial_model_result` | Automatic revision usage ID prefix `editorial-e67a8ac6`: one matching row; UTF-8 bytes of its `response_json` SHA-256 `0d1a9e1928de11d8a6f85adcf1f78182ec5d67a6ae0545c2a42d2e5c79a70d22`. Verifier prefix `editorial-951814a3`: one row, response hash `59bb8dcf12d08fe7f09c01f637ecebd032872db8a178adc532af7a2fd1ec954e`. Private-copy verifier prefix `editorial-4da2e55a`: one row, response hash `1f40791db2f73ea9eb97d61c1723898c40dc576b636a986330e93858cee90a0f`. These hash the stored text's UTF-8 encoding, not an exported file or a canonical JSON serialization. |
| Snow leopard | `.local/direct-news-launch/private-czech-reading-copy.json` | File SHA-256 `a1e57b3a6ec23c29f48e51223c63874c876ffb60e843527bda6f1ab90f3ec018`. This independently edited reading copy differs from the automatic revision. |
| Pontevedra | [T-501 objection audit](T-501-pontevedra-fidelity-replay.md); `.local/research/html/<sha256(sourceUrl)>.html` | Saved publisher HTML SHA-256 `20ba0a908b6bba6244db43629e7f4356120b2a92c99501699296531e3eff8e87`; source URL and extraction procedure are in the linked audit. |
| Pontevedra | `.local/pilot-20261204/pontevedra-review/revised/draft.json` | SHA-256 `5c805173a0459e7ea91055df2ff2725f737ecd186adccbe991522e02c475f3ec`, matching `review-evidence.json`, `owner-verdict.json` and `verification/summary.json`. The latter records one request, hold and zero releases. The owner decision is ready for private verification. |

## Candidate claims and split

Keep every variant of one story in the same split, including originals, drafts, counterfactuals and related claims. Assign snow leopard to **development** and Pontevedra to a **reserved cross-story group**; the latter is not blind: its findings and counterfactual appear in existing documents. Exclude it from prompt development and rule tuning going forward, but obtain new independently reviewed, previously unseen publisher-story groups before making held-out performance claims. Do not select or split individual claims after observing results.

| ID | Group / origin | Source and candidate location | Expected claim-level finding |
| --- | --- | --- | --- |
| S1 | Development / observed | Snow leopard source 4; automatic revision 3; T-401 case A | Different named species substituted: material error. Hold. The saved verifier identified it. |
| S2 | Development / observed | Same source 4; private copy body 2; T-401 case B | Broad ungulate wording is supported and does not substitute a different species. |
| S3 | Development / observed | Source 17; private perex and body 5; T-401 case C | The attributed intervention-village scope and outside-area qualification are present across the edition. Do not call them absent. |
| S4 | Development / observed | Source 7–9; private body 1; T-401 case D | Corral construction, attributed repairs and attributed estimate are present; do not call those details absent. |
| S5 | Development / observed | Source 6, 14, 21; private body 4; T-401 case E | The retained livelihoods, demand and insurance details are present. Compression remains a contextual editorial judgment. |
| P1 | Reserved / observed | Pontevedra source 19; revised perex and body 4; T-501 issue 8 | The attributed 97% reduction is in the perex and the separate 70% figure is in body 4. Both are present despite the saved checker objection. |
| P2 | Reserved / observed | Source 16; revised body 1 and 3; T-501 issue 7 | Access conditions and time-limited deliveries are present; do not call the time restriction absent. |
| P3 | Reserved / observed | Source 28–32; revised body 5; T-501 issue 11 | Several limitations and initial opposition are present; assess the omitted temporal nuance in context, rather than asserting the retained limitations are absent. |
| P4 | Reserved / **synthetic counterfactual**, not an observed checker result | Same source and draft binding as P1, but change only the attributed, city-centre 97% reduction in the perex to 7%. No altered draft has been created. | Material alteration of the outcome figure: hold. Retain the original attribution and scope. |

P1 and P4 are paired controls, not two independent stories. S2–S5 refer to one reading copy and S1 to a separate automatic revision of the same original. The Pontevedra chronology concern in issue 5 remains a review concern; this selection does not convert it to a false omission or resolve the whole edition. The full objection audits, including qualifications and omitted details, remain authoritative context for these provisional labels.

## Run the offline diagnostic

The [fixture](../../fixtures/editorial-calibration/t403-fidelity-v1.json) records the nine provisional judgments, split, origin and exact evidence pointers. From the repository root, generate a receipt template inside the ignored archive and fill in the judgments from the diagnostic recording you want to examine.

```sh
(umask 077; python3 scripts/editorial/evaluate-fidelity.py --template > .local/t403-receipt.json)
python3 scripts/editorial/evaluate-fidelity.py .local/t403-receipt.json
npm test -- tests/editorial/t403-fidelity-diagnostic.test.ts
```

The template is a single `t403-fidelity-receipt-v1` JSON object with a `receipt_id`, the pinned `configuration_sha256` of the fixture and a `cases` array. Use a private, meaningful receipt ID. Keep each submitted row's `case_id`, `group`, `origin` and `bindings` verbatim. Each binding identifies the source, candidate or recorded checker evidence and contains the artifact ID, SHA-256 and exact pointers. JSON pointers use zero-based array indices. The table above uses one-based paragraph and issue numbers.

- Use `flagged` when the recording alleges the particular factual error or missing fact in the case. Use `unflagged` when the recording was adjudicated for that claim and made no such allegation. A whole-edition hold supplies neither judgment by itself.
- Keep `unresolved` for examined claims with disputed or uncertain normalization. Remove rows for which no result was submitted. For S2 and S4, the fixture binds the observed source and reading copy. Consult the audit when assigning any label to those claims.
- P4 accepts only a synthetic diagnostic result. The validator derives the variant in memory from the exact P1 draft, verifies one numeric change confined to the perex, then matches its separate SHA-256. It hashes UTF-8 compact JSON with sorted keys and retains the private base draft in the ignored archive.

The template can be generated without the private archive. Evaluation requires the exact local evidence for every submitted row. It opens SQLite read-only and reuses the repository's existing offline HTML extractor for Pontevedra, which needs the locally installed Node dependencies. It verifies both the raw capture and the extracted paragraph sequence before checking the source pointers. Invalid evidence, duplicate cases or mismatched groups invalidate the receipt and return exit code 2.

The report groups cases by source story, candidate and observed or synthetic origin. It counts flagged material errors, missed material errors and wrongly flagged supported claims. For each category it gives the fixture total and resolved denominator, and lists missing and unresolved cases separately. These are counts against the provisional judgments for the supplied receipt. A model comparison requires independently reviewed, previously unseen publisher-story groups. The report carries no publication decision.

## Preserved decisions and ratings

The snow-leopard automatic candidate remains `hold` / `fidelity-unavailable` in `.local/direct-news-launch/ready-czech-edition.json`; the separate private reading copy and its owner 4/5 rating do not override it. The English original's separate 4/5 rating is likewise version-bound. Pontevedra's earlier D-031 factual hold and the D-033 revised-draft hold both remain in force. The revised owner verdict authorizes private verification only. The manual objection audit is not a comprehensive factual pass. No rated desk records were changed, and no model call or publication occurred for this selection.

## MIT News development cases · 2026-12-05

Keep these two claims together as development evidence. The archived publisher HTML SHA-256 is `13313fd31bb3210599533e1e3db476da2af4ce2e38a02f3a59c531040ed8b5ae`. The revision and second factual result are in `editorial_model_result` in `.local/t506-next-candidate/live-once/news.sqlite`. The SHA-256 digests of their stored `response_json` are `4ec99d47206ac02c1bf3073cca6130dbd2e0d86513526748f837fc60ac69a433` and `2e4434926cb78a6c9b51cdaa4ad64c709da2b6bc26345851082399a980672a5e` respectively. The live article remains held. [Publisher original](https://news.mit.edu/2026/tiny-superconducting-sandwich-could-help-computers-use-less-energy-1120) · [Trial evidence](../superpowers/plans/2026-12-05-t506-real-story-launch.md#mit-news-live-edition--2026-12-05-utc)

| Source paragraph | Expected claim-level finding | Observed factual check |
| --- | --- | --- |
| 9 | The source compares bit-writing energy with traditional semiconductor cells. The revision omits the comparison. | Flagged the material omission. |
| 16 | System-level energy savings remain unquantified. The revision preserves this caveat in paragraph 5. | The objection acknowledged that the caveat was present. |

## Optional Sound intuition development audit · 2026-12-05

Use these observations as development evidence. In the normal MIT extraction, source paragraphs 16–17 describe worse performance with altered sound distributions and attribute to a researcher the inference that people learn the regularities of everyday sounds. The revised draft's paragraph 5 preserves that qualified inference about a possible mechanism. Source paragraph 3 says listeners do not rely solely on matching one sound cue to one physical property. Revised paragraph 1 overstates this as if they do not make that connection at all. The second check identified that overstatement. The second check also identified incorrect Czech grammar in revised paragraph 3, making the description of who struck an object unclear. The first check identified similar ambiguity in the first draft's paragraph 2. [MIT News source](https://news.mit.edu/2026/sound-intuition-how-we-infer-objects-create-sounds-1130) · [Study record](https://pubmed.ncbi.nlm.nih.gov/42993574/)

The archived `.local/t506-opening-candidate-audit/budget-candidates/gentle-next/mit.html` has SHA-256 `f5537c26f112d9762199f8782b312501e90e73d47fc7d1f01a6052ed1ab387ba`. Paragraph numbers above are one-based from `extractArticle` with the `mit-news` pilot. In the read-only `trial/live-once/news.sqlite` under the same archive, the following `editorial_model_result` usage IDs identify the four rows; hashes are SHA-256 of the UTF-8 encoding of stored `response_json`.

| Stage | Usage ID | Response hash |
| --- | --- | --- |
| First draft | `editorial-371ff72f12b3fe50cfc5c2e848eea56ebeb323b1d86cb25f37d9091df2586f96` | `c79ea10144be0a2addcb37c949dd09b3adf42cf96425a96aa122614af700c3ef` |
| First check | `editorial-4fd2f2e4974f58c9453551394c7308e47f849d79a22e944d023b1c0c1a51288e` | `9ede3128b0a0278d8d926f04f9ec572627552a013478512fe0c4d340a389ffc0` |
| Revision | `editorial-5e9ba9a3f1d4543731a8296961c3b23b50a83af263f2addce586de7a902b8f25` | `d9133f348f6395b21dd1450dc56c3f41254588af9d2d576a65f478e614d3ef41` |
| Second check | `editorial-07d6a3c52397b20f31c742337b2726261cfb8aed234609a1ffefb1ba3df64362` | `2c784bf65ed67c58ca1e9599b3b20548788a3821d602618ec5f58f0e32b0a3d5` |
