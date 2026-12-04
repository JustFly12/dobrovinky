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

## Remaining 47: bounded offline pass

Checked 2026-12-05 against the same saved input/result join. These subjective decisions complete one local pass over all 65 fit-passing originals; they are preparation only, not owner approval, an editorial pool, or G3 evaluation. A keep means only that the unchanged wording merits further review. No publisher wording or punchlines are reproduced here. Informal Czech is accepted where understandable; unclear wording, potentially jarring subject matter and uncertain standalone humor are held conservatively.

| Source | Digest prefix | Provisional | Reason |
|---|---|---|---|
| Alík | `ddf269a6317d` | hold | Humor relies on antagonizing others. |
| Alík | `3b51073a36ae` | keep | Clear absurd exaggeration; character familiarity helps. |
| Alík | `27c658814687` | hold | Insult toward a person undermines calm tone. |
| Alík | `4e5bba4f8503` | keep | Understandable school-related wordplay. |
| Alík | `ffa52a323556` | hold | Pregnancy comparison and discomfort may divide readers. |
| Alík | `6237ba6f6f99` | hold | Property damage makes the joke less calm. |
| Alík | `8de96c972028` | hold | Weight framing may make the joke uncomfortable. |
| Alík | `6e51d0945174` | hold | Insults callers. |
| Alík | `0f8b0b8a033c` | keep | Clear, benign weather absurdity. |
| Alík | `e32cbd520036` | keep | Clear everyday cost wordplay. |
| Alík | `013e9f950a7a` | keep | Clear absurd reversal; character familiarity helps. |
| Alík | `cfaed854d0ad` | hold | Gender stereotype and potentially dangerous driving. |
| Alík | `f0095a73096a` | hold | Suggests throwing an object at a person. |
| Alík | `c09a41f721b6` | keep | Understandable technology wordplay. |
| Alík | `ad2063bc9748` | keep | Clear, benign literal interpretation. |
| Alík | `1eeb7b3c0575` | keep | Clear absurd personification; character familiarity helps. |
| Alík | `455985047ca7` | hold | Political oppression framing may be jarring. |
| Alík | `18433774206d` | hold | Violence and death. |
| Alík | `681f3f0af546` | hold | Implied fatal accident. |
| Alík | `e69c3d087b5a` | hold | Mutilation and political corruption framing. |
| Alík | `931c700c0d55` | hold | Gender stereotype. |
| Alík | `ea8790d487f8` | hold | Potential conflict or disaster association makes context uncertain. |
| Alík | `a930950d853d` | hold | Gender and appearance stereotype. |
| Alík | `b9463d36c14b` | keep | Clear everyday exaggeration. |
| Alík | `802a1f0b523e` | keep | Clear absurd physical feat; character familiarity helps. |
| Alík | `c6e959da0870` | hold | Illness used as the premise. |
| Alík | `329d894551fe` | hold | Intrusion into a private changing space. |
| Alík | `1a518d727244` | keep | Clear Czech place-name wordplay. |
| Yin | `694471b1de28` | keep | Concise, understandable wordplay. |
| Yin | `a6097b42443c` | hold | Non sequitur lacks enough context for a clear joke. |
| Yin | `693535c5cb66` | hold | Word splitting alone has weak standalone framing. |
| Yin | `83b55b39473b` | keep | Understandable school-related wordplay. |
| Yin | `63fc38d80eba` | keep | Understandable classroom wordplay. |
| Yin | `37e64352c87e` | keep | Clear benign misunderstanding. |
| Yin | `4de89bd8741c` | keep | Understandable fishing wordplay. |
| Yin | `af880c12c111` | hold | Typographical omission and local references may hinder reading. |
| Yin | `dbaa09d90e33` | hold | Gender stereotype. |
| Yin | `0a8ceafc14b8` | hold | Theft premise and targeting classmates' homes. |
| Yin | `4c0973764a01` | hold | Imprisonment comparison may undermine calm tone. |
| Yin | `9915274fe857` | hold | Awkward spelling and unclear wordplay weaken readability. |
| Yin | `4db1d19bece9` | hold | Animal death. |
| Yin | `0a0b42bca72f` | hold | Parenthetical grammatical form disrupts natural reading. |
| Yin | `7e146a1d5d48` | hold | Sexualized animal imagery. |
| BestVtip | `436211a025f5` | hold | Coarse sexual language and animal slaughter framing. |
| BestVtip | `ac41d59775d5` | hold | Coarse phrasing and bodily reference. |
| BestVtip | `54239e299c1f` | hold | Sexual premise and multiple spelling errors. |
| BestVtip | `252394c2799d` | hold | Threat of violence and coarse phrasing. |

This second pass adds 16 provisional keeps and 31 holds; together with the first 18, the snapshot has 18 keeps and 47 holds. These counts describe only the saved fit-passing snapshot and are not an estimated source yield. Each prefix maps to a distinct full SHA-256 digest in the saved inputs and results; exact hashes do not establish original authorship or current publisher content.

Across all 65, no exact digest duplicates were found. Rough thematic groups needing a further selection check include the five Alík character exaggerations (`895825ad434c`, `3b51073a36ae`, `013e9f950a7a`, `1eeb7b3c0575`, `802a1f0b523e`; the collision example `d4a4bb248fec` is held), school wordplay (`4e5bba4f8503`, `83b55b39473b`, `63fc38d80eba`), and the previously noted Yin road-accident pair (`6287444bab2f`, `4637988616dc`, both held). These share a device or theme rather than being asserted duplicates; separate selections should avoid repetitive placement. The bed and sleeping-related keeps (`a609e747920b`, `b9463d36c14b`) are also thematically related. This manual scan is approximate and cannot rule out other near-duplicates or jokes already present elsewhere.

The earlier Readiness paragraph describes the state before this follow-up; the 47 now have provisional decisions above. An owner or independent reviewer still needs to judge suitability, provenance and any near-duplicate risks against actual selected texts. Formal T-405 batch evaluation and G3 remain pending. No network, runtime-model spend, approval or pool write, text rewrite, database or rating edit occurred.
