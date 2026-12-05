# T-404 saved full-input gap diagnosis

2026-12-05. One offline pass over the 15 frozen held-out full-story captures used the existing publisher routing and `extractArticle` from `lib/ingestion/article.ts`. The private source bytes and frozen labels remain unchanged. No owner ratings, model calls, network retrieval or publication were involved. Case references below are prefixes of the saved body SHA-256; they identify evidence without reproducing story text. The [preflight](T-404-benchmark-preflight.md) reports the prior reservation sizing, not model performance.

| First production extractor result | Cases | Observed structure in saved evidence |
| --- | ---: | --- |
| Whole | 1 | `397cc303`: one article container; existing checks passed. |
| Partial extraction: multiple article roots | 6 | `db7c9c86`, `e78d1293`, `5803762c`, `d6a162ce`, `841e7b96`, `151998b5`: two to nine visible `article` elements, including related-card containers or nested articles. The extractor rejects multiple or nested roots before assessing completeness. |
| Partial extraction: single unmarked article | 3 | `32d595a6`, `db51b620`, `6d708547`: one visible article, but no recognized body marker, matching structured article body or declared word count was found in the capture; the generic completeness check holds these. |
| Article template | 3 | `58eb7fcd`, `a9b6cfcf`, `a70a5cb6`: no recognized article or marked body root; visible long paragraphs exist elsewhere. |
| Article metadata | 2 | `bff9d4af`, `7eacc416`: visible headline and a canonical link exist, but the saved `og:url` does not normalize to the requested URL under the current route; the metadata check holds both. |

All 14 held captures contain multiple visible paragraphs of at least 50 characters. This establishes that visible prose is present, not that any capture is complete or that the prose is accessible for reuse. The table identifies the first failing guard only; subsequent guards may still hold after any correction. The single-root diagnosis reflects the inspected page metadata and current guard, not a proof of absent source content. No access restriction was bypassed, and a visible body must not override an access, continuation, identity or completeness hold.

## Bounded parser patterns for separate investigation

1. **Distinguish a unique primary story from related or nested article containers.** The six multiple-root captures are reproducible fixtures. Consider a primary root only where independently verifiable document structure and identity establish an unambiguous story boundary; retain holds for ambiguous or nested content, continuation and access notices. Check all visible story paragraphs, captions and material caveats, not just the largest container. The selected root must still pass the other guards.
2. **Recognize a verified visible body within an otherwise unmarked page.** The three template holds offer candidate examples. Any new marker must be structurally specific and independently checked against the exact saved page and complete visible story, including headings, inline text and captions. Do not treat arbitrary page-wide paragraphs or structured metadata alone as a complete article. The three single-root cases also need independent completeness evidence, not merely a relaxed marker rule.

The two metadata mismatches require a separate identity investigation; their canonical and social metadata disagreement must not be silently ignored. None of these candidates establishes that changing the production parser is safe. Each pattern needs representative positive and adversarial tests, independent review and a fresh complete-extraction check before use.

## Benchmark preparation option

For this finite private benchmark, prepare a separately reviewed, non-production transcription of each exact saved capture into the full-stage input schema. Preserve the complete visible story, material qualifications, captions and attribution, record any unresolved access or continuation issue as a hold, and independently compare every resulting input against the original bytes. Bind each private input and review record to the frozen case's original body digest, plus a digest of the transformed input and the preparation method. Keep the original label, membership, group and split unchanged; report missing or ambiguous cases rather than substituting a summary or calling a partial extraction whole. The evaluator's original `evidence_sha256` must continue to refer to the frozen body, while the separate transformed-input digest proves what was sent. This option is proposed, not validated or approved. It changes the representation sent to a model and requires predeclared treatment and independent review before sizing or comparison. Any unresolved missing material prevents a claim of full coverage.

The reviewed selection validator passed for v1–v12: 242 admissible cases in 241 groups, including 56 held out. The local diagnostic reproduced 1 whole and 14 holds, matching the prior preflight. It made no completeness certification and establishes no cost bound for the remaining inputs.
