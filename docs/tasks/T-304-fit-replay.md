# T-304 offline fit-input replay

Verified 2026-11-29 against the 460 metadata rows in `docs/research/jokes.json`, using cached source HTML and the accepted `lib/joke-fit.ts` validator. This is input preparation, not completion of T-304 or approval of a joke pool.

| Source | Recorded rows | Hash-verified / evaluated | Pass | Reject | Unknown | Raw-SHA unique passes | Duplicate pass rows |
|---|---:|---:|---:|---:|---:|---:|---:|
| Alík | 144 | 144 | 33 | 111 | 0 | 33 | 0 |
| Yin | 102 | 102 | 20 | 82 | 0 | 20 | 0 |
| Bestvtip | 114 | 114 | 9 | 105 | 0 | 9 | 0 |
| ČSVD | 100 | 100 | 3 | 97 | 0 | 3 | 0 |
| **Total** | **460** | **460** | **65** | **395** | **0** | **65** | **0** |

The total unique count is global, not a sum assumed to exclude cross-source duplicates: all 65 passing rows have different recorded raw UTF-8 SHA-256 hashes. No rows were unavailable or hash-mismatched. The two inaccessible routes documented in `docs/research/jokes.md` remain at zero; this replay did not access or bypass them.

| Validator's first returned reason | Alík | Yin | Bestvtip | ČSVD | Total |
|---|---:|---:|---:|---:|---:|
| fits | 33 | 20 | 9 | 3 | 65 |
| too-many-characters | 3 | 35 | 67 | 34 | 139 |
| malformed-whitespace | 91 | 47 | 37 | 62 | 237 |
| unsupported-glyph | 17 | 0 | 1 | 1 | 19 |
| **Total** | **144** | **102** | **114** | **100** | **460** |

These are first-return reasons, not independent counts of every possible defect. Preserved hard breaks can yield `malformed-whitespace`; rows exceeding the character limit are rejected earlier. Zero results occurred for the other validator reasons.

## Method and evidence

The ignored scratch script `.local/tasks/t304-fit/reconstruct.py` reuses the original HTML parser class from `.local/jokes/extract.py` and reproduces the original initial and gap extraction methods from `.local/jokes/extract.py` and `.local/jokes-gap/build.py`. It joins candidates to research rows by source and ID, and only supplies text when its SHA-256 over UTF-8 exactly matches the recorded hash. It preserves the recorded normalization, including line breaks and lack of NFC normalization; it does not rewrite text. `.local/tasks/t304-fit/replay.ts` imports and calls `validateJokeFit` directly for each verified text. Scratch inputs and results remain ignored and contain no deployed material.

Commands run from the repository root:

```sh
python3 .local/tasks/t304-fit/reconstruct.py
node --import tsx .local/tasks/t304-fit/replay.ts
```

Both exited 0; the replay printed the counts above. The earlier 89 provisional passes in `docs/research/T-104-rereview.md` used the preliminary 220-codepoint/no-break criterion; they are not the final calibrated fit result. The current validator uses the 160-codepoint, 18-character word, five-line and 304px rules in `lib/joke-fit-rules.json`.

The sample is not a production pool: exact SHA equality is the only duplicate check here, and near-duplicate handling, family suitability, quality review, collection, rotation and actual pool approval remain outside this replay (T-405/G3 and T-304). Results apply only to these cached, hash-verified samples and the present validator and calibration; typography or validator changes require a new replay.
