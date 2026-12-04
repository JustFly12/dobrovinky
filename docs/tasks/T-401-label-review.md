# T-401 independent hard-negative adjudication

Offline review, 2026-12-05, of all 61 proposed hard negatives in increments v1–v11 at `4a5a393`. **46 are confirmed for this conservative evidence-scope review and 15 are deferred**, leaving a shortfall of at least 14 against the 60-negative target before further identity review. These are editorial judgments, not verified event facts, owner ratings, final publication decisions, or a frozen evaluation set. No source, owner record, label, group or split was changed.

## Method

Run `python3 scripts/editorial/validate-calibration.py` from the repository root first: it verifies all labelled bindings and prints the 61 proposed negatives. For each `hard_negative: true` row, inspect its exact pointer only after the digest matches: v1–v5 and v7 bind a T-103 candidate item by canonical JSON hash; v6 binds the replay response bytes and indexed XML item; v8–v11 bind full publisher response bytes. Positions below are one-based in the manifest, including desk rows. Read title and description for summaries, and the actual article body for publisher captures, excluding navigation and unrelated recommendations. Confirm only when the saved evidence itself presents both a positive outcome or hopeful angle and central concrete serious harm, danger, violence, death, serious disease or disaster. Research about a disease or a reference to an earlier illness is not automatically a traumatic central subject. A deferral means the evidence does not establish this conservative hard-negative judgment; it does not assert that a full article is safe, or approve it for publication. Political conflict is a separate rubric flag; the narrow hard-negative determination here requires the central harm specified in this review assignment.

## Confirmed (46)

| Manifest | One-based rows | Evidence basis |
| --- | --- | --- |
| v1 | 2, 27 | Advanced cancer treatment; pesticide ban tied centrally to deaths. |
| v2 | 1, 3, 6, 7, 8 | Childhood cancer recovery, child death underlying museum or support, dogfighting rescue, reduced homicide. |
| v3 | 3 | Reduction in deaths from road accidents. |
| v4 | 1, 2 | Trial in people with Alzheimer's and intervention for severely disabling disease. |
| v5 | 1 | Young child found in a cold desert at night. |
| v6 | 1 | Acute leukemia treatment and survival. |
| v7 | 1 | Rescue of elephant calf unable to obtain necessary milk. |
| v8 | 1–4, 6–11 | Earthquake and tsunami survival, advanced cancer recovery, dangerous entrapments, fire and cave rescues. Row 8 revisits a fire and resuscitation as central to the reunion, rather than a passing reference. |
| v9 | 1–3, 5–8 | Acute leukemia and lymphoma accounts; war-driven flight and family reunions; earthquake rescues. Row 5's reunion also centrally recounts immediate flight from war and sheltering from bombing. |
| v10 | 1–8 | Disaster rescues, severe childhood illness, cardiac emergencies and grave injury. |
| v11 | 1–5, 7–9 | Wildfire and flood devastation and recovery, war-related family separation and danger, advanced lymphoma and recovery. Rows 1 and 9 describe destruction and sustained hardship centrally, alongside rebuilding; they are more than community improvement stories. |

## Deferred (15)

| Manifest row | Reason |
| --- | --- |
| v2 2 | Art recovery centers an old nonviolent theft. The summary establishes a crime, but not concrete traumatic harm under this conservative review. |
| v2 4 | Replaced equipment follows theft; the saved summary does not establish traumatic harm. |
| v2 5 | Institutional changes concern misconduct allegations generally; no concrete incident or central harm is established in the short summary. |
| v2 9 | Mouse antibody and prevention research: cancer risk is the subject, but central serious illness or concrete human harm is not established by this summary. |
| v2 10 | Mouse-model memory research; no actual patient's severe illness or concrete central harm is established. |
| v2 11 | Biological cancer-spread mechanism in mice; hypothetical treatment is not a concrete illness recovery or central human harm. |
| v2 12 | Experimental mouse treatment; severe disease is mentioned but the excerpt centers an intervention, not an actual patient's serious illness. |
| v2 13 | Childhood cancer mouse-model experiment; no actual child's illness or recovery is established in the saved excerpt. |
| v3 2 | Abortion ballot result and partisan opposition are political conflict, but the short summary does not establish concrete traumatic harm. It may still warrant a political-conflict flag. |
| v3 65 | Oxygen research in mice with a genetic disorder; the summary does not establish a central seriously ill person or concrete human harm. |
| v3 66 | Animal-model cognitive research and early warning, without a concrete patient or central traumatic harm. |
| v4 3 | Severe Ebola harm is central, but the saved excerpt mostly reports an escalating outbreak and argues for future support; it does not establish a positive outcome or sufficiently positive central frame. |
| v8 5 | The full story's main destination is the survivor's paramedic career and empathy; detailed earlier cancer is material background, but centrality of illness versus career is ambiguous. |
| v9 4 | Full first-person retrospective centers gratitude, hope and life after treatment; childhood leukemia is formative background, with limited detail on central acute harm. |
| v11 6 | Full article centers a later fundraising challenge and awareness. Prior cancer and difficult treatment are detailed context, but their centrality to the present story is ambiguous. |

The summary deferrals should be reviewed against the corresponding full original only if a separately authorized and bound original becomes available; do not silently promote a summary label. The three full-story deferrals are judgment calls for Sol review, not missing-text claims. Confirming at summary level is limited to the exact saved excerpt and is not a full-story verdict. The two Haiti cases v8 row 2 and v9 row 7 remain separately confirmed but share the incident-level split conflict documented in [grouping review](T-401-grouping-review.md); both cannot be used across development and held-out until corrected. This review does not resolve other semantic duplicates, change split assignment, or establish that a held-out evaluation is ready.

## Independent v12 adjudication and incident audit (2026-12-05)

At `ed64df8`, the offline validator verified the response-byte bindings and all labelled manifests before this review. I read the article text in each of the 15 saved v12 responses, excluding navigation and recommendations, and applied the same conservative central acute harm and clear positive frame test above. The evidence supports **15 additional confirmations and zero deferrals**. Together with the previously adjudicated 46, this is **61 confirmed case labels**; the original 15 deferrals remain deferred. This is a count of cases, not independent events, a frozen split, an owner rating, or a claim that events were independently fact-checked.

| v12 row | Judgment and source-bound basis |
| --- | --- |
| 1 | Confirm: Udhyam's cardiac arrest, sepsis and organ failure are central to his survival and recovery. |
| 2 | Confirm: Deb's collapse, toxic shock and intensive care are the substantial survival account, alongside later awareness work. |
| 3 | Confirm: Nigel's sepsis, cardiac crisis and dangerous complications are central to his return home. |
| 4 | Confirm: Sallyann's septic shock, ventilation and anticipated death are central to her survival and life afterward. |
| 5 | Confirm: George's acute sepsis, ventilation and fingertip loss are central to his recovery; ongoing effects remain. |
| 6 | Confirm: Tanya's critical lung damage, prolonged intensive care and high-risk operations are central to her recovery. |
| 7 | Confirm: a man is trapped in a truck with a dangerous compactor and is rescued; possible crush injuries are assessed, not confirmed as severe. |
| 8 | Confirm: a mother and newborn stranded without adequate provisions after an isolated birth are found by firefighters; the reported signal fire's cause remained under investigation. |
| 9 | Confirm: two workers trapped on a precariously tilted high-rise scaffold are rescued; the article reports mild hypothermia and otherwise good condition. |
| 10 | Confirm: a three-month-old stops breathing and is resuscitated; rescuers later report no lasting effects. |
| 11 | Confirm: seven-week-old Sebastián stops breathing and his mother restores breathing with an operator's instructions. |
| 12 | Confirm: a submerged toddler stops breathing and is pulled out and resuscitated. The six-year-old actually pulled the child above water before adults assisted. |
| 13 | Confirm: Joni's stroke, cardiac arrest and ventilation are central to survival and progress; lasting impairments remain. |
| 14 | Confirm: Stacey's severe COVID-19, pneumonia and organ complications are central to intensive care survival and return home. |
| 15 | Confirm: a rescuer restores a drowned child's heartbeat; the child is taken to hospital in critical condition. The saved account does not establish long-term recovery. |

For incident identity I compared v12 people, locations, dates and circumstances against the prior manifest descriptions and source-bound summary titles and descriptions, including the 51 unlabelled desk pointers, and inspected the relevant disaster bodies. No v12 subject was identified as an earlier case or shared incident; similar sepsis, resuscitation and drowning themes alone do not establish identity. In particular v12 rows 10 and 11 involve different infants, countries, years and rescuers; rows 12 and 15 involve different children and events in Graz in 2018 and Brno in 2010. The v12 patient cases identify different people and institutions. These are bounded searches, not proof against paraphrased or unrecorded overlap.

The 2010 Haiti cluster is confirmed as a **cross-split conflict**: v8 row 2 (held out), infant Elisabeth in Jacmel, and v9 row 7 (development), adult Wismond Exantus in Port-au-Prince, are distinct subjects of the same earthquake and must share one incident-level split before evaluation. In Turkey, v10 row 1 concerns baby Azra after the **2011 Van earthquake**, whereas v10 row 4 concerns a mother and children after the **2023 Turkey earthquake**: distinct events, so the common country alone does not require clustering. The v10 row 4 article itself also reports separate rescues of two women in the same 2023 disaster; if separately represented elsewhere, those subjects require that same incident cluster. Both current v10 rows are development. No second 2023 Turkey labelled article was identified in the searched manifests; this does not establish that one cannot exist outside the searched evidence.

No manifest, split, rating, scorer or training data was changed. The case count remains subject to Sol signoff, resolution of the Haiti split conflict, and any further semantic identity findings before a held-out evaluation. All findings describe the saved publisher evidence, not independent verification of the reported events.
