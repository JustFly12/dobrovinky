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
