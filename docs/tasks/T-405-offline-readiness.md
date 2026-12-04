# T-405 offline joke readiness

Checked 2026-12-05. This is a bounded, subjective first pass, not publication approval or completion of the G3-dependent T-405 batch. No source text was changed, and no database, ratings or pool was edited. Original text and the separately recorded translation remain in ignored private evidence. Labels below mean **keep for further review** or **hold**, never publish.

## Snapshot and method

The existing T-304 input and result files each contain 460 rows. A fresh read joined source and ID, recomputed SHA-256 over each of the 65 passing input strings as UTF-8, and found 65 matches and 65 distinct digests: Alík 33, Yin 20, BestVtip 9, ČSVD 3. This checks the saved snapshot, not current publisher pages. Fit is layout validation, not joke quality. See [fit replay](T-304-fit-replay.md).

Read the first five passes per source in saved result order, except ČSVD has three: 18 originals total. This convenience sample is not random or representative. The digest prefixes below locate the unchanged texts in `.local/tasks/t304-fit/inputs.json` and the matching results; the full hashes are in those files. Reviewed Czech clarity, calm suitability, whether the text works as a joke, missing context or rewrite needs, and apparent duplicates within this sample. Reasons are conservative subjective judgments; stylistic taste is not an owner rating.

| Source | Digest prefix | Provisional | Reason |
|---|---|---|---|
| Alík | `f32371c6c8c0` | hold | Gender stereotype; clear joke but at someone's expense. |
| Alík | `895825ad434c` | keep | Clear absurd reversal; familiar character is context. |
| Alík | `ce7fece3abde` | hold | Coarse phrasing may conflict with calm tone. |
| Alík | `d4a4bb248fec` | hold | Collision context undermines calm tone. |
| Alík | `a609e747920b` | keep | Clear everyday exaggeration and calm tone. |
| Yin | `6287444bab2f` | hold | Wordplay is clear but road injury framing may be jarring. |
| Yin | `5e02219ac0e0` | hold | Animal harm implied. |
| Yin | `38c3e0effe8d` | hold | Short exclamation lacks enough context for a clear joke. |
| Yin | `4637988616dc` | hold | Clear wordplay but accident framing may be jarring. |
| Yin | `2265c7aff3ae` | hold | Animal harm and dated group label. |
| BestVtip | `b1ce56626064` | hold | Drowning and gender stereotype. |
| BestVtip | `0e2ce4e69ce3` | hold | Pronoun and punctuation errors obstruct natural Czech; would require rewriting. |
| BestVtip | `66f16476b290` | hold | Unsettling implication conflicts with calm tone. |
| BestVtip | `341eada29b25` | hold | Threat to children's beliefs and ambiguous context for intended audience. |
| BestVtip | `129b9d97c90b` | hold | Sexual medication reference; suitability uncertain. |
| ČSVD | `b64d6a559672` | hold | Incorrect punctuation needs a rewrite; otherwise a clear observation. |
| ČSVD | `c215d3847788` | hold | Sexual abuse reference is inappropriate for this tone. |
| ČSVD | `94e456abb42e` | hold | Missing punctuation and weak standalone framing; rewrite would be needed. |

Two provisional keeps and 16 holds are not an estimated acceptance rate for the remaining 47. No exact digest duplicate exists among all 65; two sampled Yin jokes use a similar accident-and-food setup, so exact hashing does not settle thematic duplication. A broader near-duplicate review remains necessary.

## Saved Chuck Norris examples

The separate ignored `.local/tasks/t405-chuck/review.json` holds two previously recorded examples. The English original `bwoz2uwsqnwmyawyxdvo1w` and its separate Czech draft remain **hold**: the translation is concise and appears faithful, but the punchline depends on game familiarity and the draft is not source-extraction proof. The Czech BestVtip original `gdb1wizm` remains **hold**: its religious setting may divide readers, and it needs an independent suitability judgment. Both are recognizable jokes. Neither is included in the 18-item count above; no wording was edited. Their provenance, full hashes and distinct translation requirements are in [the source record](../research/chuck-norris.md). The sampled Alík character joke shares the theme, not an exact text, with these examples.

## Readiness

The 47 unsampled fit passes still require individual quality review and near-duplicate grouping; the bounded pass cannot establish a viable pool or extrapolate a yield. A future review must retain each rejection reason and unchanged original, evaluate the exact displayed Czech text, preserve source and translation provenance, and resolve context and fidelity separately. G3 and the remaining T-405 batch work remain pending. No API, model runtime, network access or publication action was used in this pass.
