# Current product requirements

Updated 2026-11-30. This is the current requirement summary, not a claim that every feature is implemented. [DECISIONS.md](DECISIONS.md) explains changes; [LEDGER.md](LEDGER.md) records implementation and checks. Details remain in the [brief](Dobrovinky_project_brief_v6.md), [plan and amendments](Dobrovinky_implementation_plan_v2.md), and [architecture contracts](docs/architecture/contracts.md).

- Build a calm Czech news reader intended for the owner and friends. Use relevant, varied images and complete articles; screening must hold or reject unsuitable and uncertain content.
- Pages and images open without a password. Keep robots exclusion and noindex. The web reader has no editorial database/object-store write credential or OpenAI key; trusted changes use the operator path.
- Current UI scope is mobile at 360, 375, 390, 412 and 430 CSS px. Desktop requires explicit permission. The header/logo/category-chevron changes and whole-site Czech/Russian/English selection remain deferred backlog items.
- News cards contain a headline, article preview and image. Empty ad/house reservations and their gaps are removed. Render available content naturally without fabricated statistics or blank fallback boxes.
- Foreign articles open in Czech with a preloaded genuine original-language version. The switch changes headline, preview, body and captions together without a network/model call. Show publisher, source link and translation notice. Czech originals have no unnecessary switch; a failed translation remains unavailable.
- Images retain provenance and credits, are relevant and suitable, and remain attached unchanged after publication. Enforce image variation across displayed feeds and pagination, including the 40-card rule and the stock-image cooldown.
- Collect existing Chuck Norris jokes alongside the Czech sources. Keep a foreign original and its attributed, faithful Czech translation as distinct versions. Send foreign jokes through translation with other foreign material when that workflow is available. Joke review is secondary to story calibration.
- Use existing Czech jokes verbatim with visible source attribution. Do not generate, shorten or rewrite jokes. Fit is deterministic under calibrated rules; editorial approval is separate. Avoid page duplicates and premature rotation reuse. Missing or rejected content renders nothing.
- Use r/UpliftingNews as the preferred discovery list. An ordinary browser may supply the Reddit post and outbound link. Attribute the article to the original publisher and preserve the Reddit post time separately from the publisher’s article date.
- The owner can read and rate real examples on a private local review page. Store a 0–5 fit score and optional reason, allow edits, and use actual owner judgments as evidence when assessing new stories. Record the publisher and Reddit discovery separately. A learned preference is advisory to screening.
- The retrospective source check is sufficient to proceed. The owner closed the temporary sampler on November 30 and waived further elapsed-day measurement for T-401.
- Ingestion and publication default to hold. Incomplete extraction, failed screening/translation, missing images and provider errors do not publish unreviewed stories or erase previously committed publication. Source/publisher withdrawal remains an explicit trusted action.
- Enforce the $10/month API cap with reservations and conservative unknown-charge accounting. G3 is required before live API use. G4 is required before provider setup and deployment; published free tiers are conditional on actual account headroom.

The owner approved the fixture-based mobile prototype at G2 on 2026-11-29. The local mobile reader subsequently passed T-306 independent review on 2026-11-30 with database-backed fixtures. The current preview uses labelled demo publications. Live ingestion, editorially approved content pools and production operation are tracked separately.

When an owner decision changes these requirements, update this file, add or supersede a decision entry, update the affected plan/backlog and ADR, and record implementation evidence in the ledger.
