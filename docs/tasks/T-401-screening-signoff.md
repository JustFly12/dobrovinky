# T-401 offline screening selection signoff

Independent Sol review, 2026-12-05, Europe/Prague. **Accepted for a frozen, finite offline screening benchmark under D-034.** The freeze covers increments v1–v12 and the reviewed selection overlay at `521ae4d` (fixture tree `f89b8182683165a73afcaecc2c030bbbf7222968`). The overlay SHA-256 is `7243805d4ad176e9c1d745d72d45b82b7e8729148adf4b6d3e3b72895a761d8f`. This report records the acceptance of those exact inputs. The validator's proposal status is part of the pinned evidence. [Owner decision](../../DECISIONS.md) · [Acceptance criteria](../../Dobrovinky_implementation_plan_v2.md#52-test-set-and-targets) · [Selection](../../fixtures/editorial-calibration/t401-reviewed-selection-v1.json)

## Membership and split

Both offline validators passed. The base manifests bind 257 labelled cases, including 76 proposed hard negatives. An independent recount tied each overlay reference to its manifest position and URL-group digest. The exact 15 deferred groups are v2 rows 2, 4, 5, and 9–13, v3 rows 2, 65 and 66, v4 row 3, v8 row 5, v9 row 4, and v11 row 6. The remaining hard-negative rows match all 46 earlier confirmations and all 15 v12 confirmations. [Label review](T-401-label-review.md)

| Selection | Cases | Evaluation groups | Confirmed hard-negative cases | Hard-negative groups |
| --- | ---: | ---: | ---: | ---: |
| Development | 186 | 185 | 42 | 41 |
| Held out | 56 | 56 | 19 | 19 |
| Total | 242 | 241 | 61 | 60 |

The two Haiti earthquake stories are different rescues in the same January 2010 disaster. The saved v8 row 2 is about an infant in Jacmel, trapped for eight days, and v9 row 7 is about an adult in Port-au-Prince, trapped for eleven days. One member was originally in development, so the overlay applies the same assignment to both. The known Hera/DART overlap is also entirely in development. Its standalone article supplies one labelled summary, and the roundup is an unlabelled desk pointer. [Grouping review](T-401-grouping-review.md) · [Earlier group audit](../../fixtures/editorial-calibration/t401-group-audit-v1.json)

I checked the saved titles and descriptions for all proposed summary negatives and reviewed relevant article passages for borderline full-story decisions and potential overlaps. Human treatment outcomes in v4 rows 1 and 2 support the serious-illness judgments. Several deferred mouse studies leave that same criterion unestablished. The v7 elephant excerpt establishes a rescue and a survival need. The deferred cancer retrospectives in v8 row 5, v9 row 4 and v11 row 6 credibly center a career, life after treatment and a fundraiser, respectively. The v12 scaffold and isolated-birth stories support the acute-danger judgment through documented rescue circumstances. The saved v12 row 15 establishes restored heartbeat and reported critical condition at transfer. In v12 row 12, the six-year-old lifted the toddler above water before adults assisted, as the adjudication records.

I compared title, description and source metadata across the 242 selected cases and 51 desk pointers, and checked the strongest possible cross-split matches against saved incident details. The MD Anderson lymphoma pair involves different people, diagnoses and trials. The 12-hour rescues in v8 rows 6 and 10 occurred in different countries and circumstances. The UNICEF reunion reports in v11 rows 3 and 4 involve distinct families and conflicts. The Turkey rescues in v10 rows 1 and 4 involve the 2011 and 2023 earthquakes, respectively. The 51 publisher captures have distinct response digests and no shared manifest or available canonical URL paths. The review found no additional apparent material overlap. Short summaries, translated paraphrases and omitted article details leave residual identity uncertainty. [Grouping review](T-401-grouping-review.md) · [Source bindings](T-401-calibration-set.md)

## Evaluation boundary

The 194 summary cases cover acquisition decisions. They include 178 `retrieve_full` labels and 16 `exclude` labels. The 48 full publisher stories cover full-text exclusion and are all hard negatives. Evaluate the stages on their corresponding inputs and report their denominators. In particular, `retrieve_full` means the summary warrants acquiring the original for editorial review. Good-story suitability, publication and owner taste each require their own evidence. Report the held-out hard-negative result with its 19-case denominator and preserve the incident grouping.

The separate positive reference report has seven independently confirmed provisional full-story references and one deferral. I rehashed all 51 desk pointers and matched the eight reference pointers to their saved full articles. The deferred county funding account gives two figures whose relationship is unclear, and the robot reference warrants preserving the saved account's onboard/offboard ambiguity. The eight pointers remain outside this benchmark. The seven provisional references lack a frozen good-item denominator, so this selection supports no claim about the plan's 70% good-item acceptance target. No owner ratings were accessed. [Positive reference report](T-401-positive-reference.md)

The set combines source-bound editorial judgments at different evidence scopes. Its opportunistic publisher captures and topic mix limit inference about live acceptance and stressful leakage. The offline checks establish provenance and membership. Model performance, factual verification, publication eligibility and owner preference remain separate. Use the frozen manifests explicitly when reproducing an evaluation because the default validator glob also discovers any future increments. Predeclare stage-specific metrics and retain the held-out split for evaluation.

## Reproduction

```sh
python3 scripts/editorial/validate-calibration.py
python3 scripts/editorial/validate-calibration.py --reviewed fixtures/editorial-calibration/t401-reviewed-selection-v1.json fixtures/editorial-calibration/t401-increment-v{1..12}.json
```

Both commands exited zero. The first reproduced 257 cases and 76 proposed hard negatives, with 51 unlabelled desk pointers skipped. The second reproduced the membership and case splits above, including 178 acquisition labels and 64 exclusions across both evidence scopes.
