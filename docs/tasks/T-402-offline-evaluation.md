# T-402 offline screening evaluation

The evaluator scores local, normalized stage decisions against the T-401 [frozen selection](T-401-screening-signoff.md). It checks the SHA-256 of every manifest from v1 through v12 and the reviewed overlay. The validator and evaluator share the same selection logic, including deferred cases and incident assignments. The evaluator reads the pinned evidence bindings, which permits scoring on a checkout without the private source captures. Run the separate T-401 validator when rechecking the original capture bytes.

## Run a recorded evaluation

Run with Python 3.9 or later from the checkout. Use a single split and one model and prompt configuration per file. Keep receipt exports and reports under the ignored `.local/` directory.

```sh
python3 scripts/editorial/evaluate-screening.py --split held_out .local/t402-results.json
```

The input is one UTF-8 JSON object with the exact fields in the example below. Use `kind: "recorded"` for decisions transcribed or exported from actual final stage receipts. Keep the underlying receipts with the run record. `run_id` identifies that run and permits 1–100 ASCII letters, digits, dots, underscores or hyphens, beginning with a letter or digit. `configuration_sha256` is the lowercase SHA-256 of the retained configuration artifact that identifies model version or routing, prompt versions and editorial policy. The evaluator echoes the declared run identity and configuration digest. Receipt authenticity and correct transcription depend on the retained run evidence.

Each result contains the exact URL-group `group_sha256` from the selected manifest row. Copy the summary's `item_sha256` or the full story's `body_sha256` to `evidence_sha256` only after confirming the receipt is for that evidence. The report lists missing group and evidence digests by stage. Submit one effective stage decision per case after applying screening policy and any escalation.

| Stage | Outcome | Meaning |
| --- | --- | --- |
| `summary` | `retrieve_full` | The summary decision sends the case to full-original acquisition, including when it asks for additional context. |
| `summary` | `exclude` | The stage explicitly screens the candidate out. |
| `full` | `editorial_pass` | The full-text editorial component passes. |
| `full` | `exclude` | The full-text editorial component explicitly screens the story out. |
| Either | `hold` | A receipt records a terminal hold at this component. |

Omit cases with missing receipts. A hold counts as an observed component decision and remains distinct from explicit exclusion. Any duplicate result, digest or stage mismatch, invalid outcome, deferred case, or case outside the selected split rejects the entire file. Exit 0 means the supplied records were accepted for scoring. Coverage is reported separately.

## Synthetic example

Save this example as `.local/t402-results.json` and use the command above. Both outcomes are invented to demonstrate the report fields. The all-zero configuration digest is a placeholder for this example.

```json
{
  "schema": "t402-screening-results-v1",
  "kind": "synthetic",
  "split": "held_out",
  "run_id": "documentation-example",
  "configuration_sha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "results": [
    {
      "group_sha256": "9b12af3efea8f8cd5cdbca262cd2ead6b0d3de96936bfe632be06468b3379250",
      "evidence_sha256": "8618cd64f82a69620b24f60f1b8cf525b4b7345f45f26d7c88be4dcb685cf0ce",
      "stage": "summary",
      "outcome": "retrieve_full"
    },
    {
      "group_sha256": "db88f78f66cf81c322cfb4ccadfd492716eed040603cc03a764ded59ada0a6d3",
      "evidence_sha256": "db7c9c86b3bf3bacdaa94a440f86a00caf2cae7a85f69b820ab46572a086bbab",
      "stage": "full",
      "outcome": "hold"
    }
  ]
}
```

Expected display is 1 of 41 summary cases and 1 of 15 full-story cases observed, with 2 of 19 held-out hard negatives observed. The summary counts one exclusion miss because the recorded acquisition decision advanced a case labeled for exclusion. The full story counts one component hold. This example supplies no model performance evidence.

## Reading the report

`by_expected` shows the frozen label totals and observed outcome counts. `missing` inventories the cases with no receipt. A group's coverage is complete when it has a receipt for each member. The overall hard-negative count covers 19 held-out cases across both stages. Its stage breakdown gives separate denominators of four summary negatives and 15 full-story negatives, with separate observed outcome counts.

`headline_targets.status` shows `insufficient_coverage` for incomplete splits. Fully covered synthetic and development runs also remain diagnostics. Even a complete recorded held-out run on this cohort lacks full-story decisions for the summary cases, a frozen eligible full-story denominator, and release outcomes. The report provides no aggregate result for the plan's zero hard-negative accepts, maximum 2% stressful leakage or minimum 70% good-item acceptance targets. A summary acquisition is permission to retrieve the original. A full editorial pass still needs the remaining release gates. Owner taste ratings have their own evidence.

As of 2026-12-05, a whole held-out set of recorded receipts is unavailable. Validation uses synthetic inputs. No thresholds were tuned.
