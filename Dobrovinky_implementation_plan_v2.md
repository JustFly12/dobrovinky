# Dobrovinky.cz — Implementation plan

For the active checkpoint, operating permissions, worker assignments and next ticket, start with [the maintained project handoff](HANDOFF.md).

**Plan v2 · 28 November 2026 · Planner: Claude Fable 5.2 (Anthropic) · Executor: the owner's Codex environment**
**Product baseline:** `Dobrovinky_project_brief_v6.md` (Revision 6), as amended by the owner decisions in Section 3.1. Place both files in the repository.

This is a plan, not an implementation. Nothing was purchased, provisioned, connected to or coded while writing it.

**Order of authority:** owner decisions of 28 Nov 2026 (Section 3.1) → the brief → this plan's recommendations. Where the brief makes publication conditional on permissions or licences (its Sections 4, 4.1, 4.2 and 5), the owner decisions replace that condition for this private first iteration.

## 0. How to read this plan

**Statement labels**

| Label | Meaning |
|---|---|
| **[C]** | Confirmed requirement from the brief or an owner decision. Do not weaken without the owner's explicit approval. |
| **[R]** | Planner recommendation. Codex may deviate with a recorded reason. |
| **[U]** | Unresolved. Needs evidence from a task. |

**Evidence labels** (for facts about the outside world)

| Label | Meaning |
|---|---|
| **[V]** | Read on the official page on 28 Nov 2026. |
| **[S]** | From a machine summary of the official page on 28 Nov 2026. Re-read the live page before relying on it. |
| **[K]** | Planner's background knowledge. Not checked for this plan. |
| **[X]** | Could not be established. Confirm at execution time. |

## 1. Summary

1. **What is being built:** a private Czech news site for the owner and one or two friends, made for fun and with no money involved, that looks like Novinky.cz on a phone, shows whole articles translated to Czech with a switch to the original, and has short Czech jokes where the ads would be.
2. **Hosting for the first iteration [C]:** the site runs on Vercel at the address Vercel provides; no domain is bought. Because Vercel cannot run a 15-minute pipeline or hold a local database, the ingestion worker runs as a scheduled, outbound-only job on the owner's existing machine and writes to a hosted database and file store (Section 4).
3. **Content [C]:** whole articles, no excerpt mode, no permission requests to publishers or joke sites. Rights questions do not block any task or gate. Source terms are written down for information only.
4. **Keeping it private [R]:** the site is on the internet, so it gets a passphrase gate and is hidden from search engines by default. This is what keeps "private, for me and a friend or two" true in practice.
   **Main source [C]:** the links posted in r/UpliftingNews, which lead to articles on many publishers. Pozitivní zprávy is low priority.
5. **Build order [R]:** phase zero proves the Codex hub-and-worker setup → reference audit and a 7-day source measurement run in parallel → static mobile prototype judged on a phone → data layer and ingestion → editorial AI → deployment and a 7-day soak.
6. **Codex models [R]:** GPT-6 Luna for routine work, GPT-6.1 Terra for visual and research work, GPT-6.2 Sol for the hub, implementation and reviews, GPT-6.2 Astra only for a few architecture and security packages if the Plus plan offers it. Plus looks sufficient if the work is spread over roughly two to four weeks.
7. **Runtime AI [R]:** `gpt-6-luna` through the OpenAI API for screening and translation, `gpt-6.1-terra` for escalations. Estimated $7–10 per month at 300 screened candidates a day. This is a separate bill from ChatGPT Plus. The owner has set a cap of $10 per month (O8); at Gate G3 the owner only supplies the key.

## 2. What planning-time verification found (28 Nov 2026)

### 2.1 Codex delegation

The pages at `developers.openai.com/codex/...` now redirect to `learn.chatgpt.com/docs/...`. Same documentation.

| Fact | Evidence |
|---|---|
| Subagent workflows are on by default in current Codex releases; the main thread spawns subagents on request or when `AGENTS.md` asks for it. | [V] |
| The desktop app "surfaces each subagent thread" so it can be opened and inspected. The CLI uses `/subagents`. The IDE shows active subagents above the composer. | [V] |
| The docs do **not** say where in the app the threads appear (left sidebar, or nested under the parent). | [X] → phase zero |
| Custom agents are **TOML** files, one per file, in `.codex/agents/` (project) or `~/.codex/agents/` (personal). Identified by the `name` field. | [V] |
| Required fields: `name`, `description`, `developer_instructions`. Optional: `model`, `model_reasoning_effort`, `model_reasoning_summary`, `model_verbosity`. | [V] |
| An agent file cannot override `sandbox_mode`, `approval_policy`, `model_provider` or `mcp_servers`. Subagents inherit the parent's sandbox and approval settings. | [V] |
| Model resolution order: explicit value at spawn, then the `[agents]` default, then the parent's model. | [V] |
| `[agents] max_concurrent_threads_per_session` caps concurrency (primary thread excluded). | [V] |
| Other `[agents]` keys: `enabled`, `default_subagent_model`, `default_subagent_reasoning_effort`. `features.multi_agent` is stable and on. | [S] |
| Built-in agents: `default`, `worker`, `explorer`. A custom agent with the same name overrides the built-in. | [V] |
| How subagent threads are titled; whether a subagent may spawn its own subagents; minimum Codex version. | [X] → phase zero |
| Reasoning effort values: `low`, `medium`, `high`, `xhigh`, `max`, `ultra`. | [V] |
| App-server: documents programmatic thread creation, but does not say its threads appear in the desktop app. | [V] (absence) |

### 2.2 Codex models and Plus limits

| Model ID | Positioning | Estimated local messages per 5 hours on Plus |
|---|---|---|
| `gpt-6.2-astra` | Most demanding work | Not stated. Plus availability unknown. [X] |
| `gpt-6.2-sol` | Everyday default | 17–180 [S] |
| `gpt-6.1-sol` | Previous everyday model | 15–160 [S] |
| `gpt-6.1-terra` | Writing, vision, computer use | 35–285 [S] |
| `gpt-6-luna` | High-volume, lightest | 350–3,000 [S] |

Weekly limits may also apply; the ranges are estimates, not fixed quotas [S]. Subagent runs use more tokens than a comparable single-agent run [V]. Fast mode costs 2–2.5× [S]; do not use it. Per-model availability by plan was not on the pages read [X].

### 2.3 Sources (recorded for information; not a gate)

| Source | Feed | What its terms say | Evidence |
|---|---|---|---|
| r/UpliftingNews (Reddit) | A subreddit normally has a feed at its address plus `.rss` and a JSON listing [K] | Not read. Reddit limits unauthenticated automated access; its official API needs a registered app and is free at low volume [K, verify in T-102]. Posts are links to other publishers' articles. | [X] |
| Good News Network | `https://www.goodnewsnetwork.org/feed` plus category feeds | No copying or reproduction without express permission. | [V] |
| Positive News | Not found on homepage | Personal, non-commercial use only; copying or derivatives need written consent. | [V] |
| Reasons to be Cheerful | Not found | No reuse statement found on the pages read. | [X] |
| Pozitivní zprávy | Not found on homepage | Terms page not read. | [X] |
| Alík.cz jokes | — | No official embed or "joke for your site" page was found, contrary to the earlier discussion. Jokes are user-submitted. `robots.txt` disallows only `/*/prispevek/*` and `/x/pesinka`. | [V] |
| Unsplash | API | Free use; API rules require hotlinked URLs and attribution. | [V] |
| Pexels | API | Free use, attribution not required. API terms not read. | [V] / [X] |

### 2.4 Runtime API prices (OpenAI, standard tier, per 1M tokens) [V]

| Model | Input | Cached input | Output |
|---|---|---|---|
| `gpt-6-luna` | $0.10 | $0.01 | $0.50 |
| `gpt-5.6-luna` | $0.20 | $0.02 | $1.20 |
| `gpt-6.1-terra` | $1.00 | $0.05 | $5.00 |

Batch prices are half of standard on every row compared [V]. Structured-output support per model was not on the pricing page [X].

## 3. Owner decisions and what follows from them

### 3.1 Decisions recorded on 28 Nov 2026 [C]

| # | Decision |
|---|---|
| O1 | The first iteration is published on Vercel. It is private: for the owner and one or two friends, for fun, with no money involved. No domain purchase now. |
| O2 | Articles are taken whole: full original text and full Czech translation. No excerpt mode. |
| O3 | No permission requests are sent to publishers or to Alík. |
| O4 | Rights and licensing questions do not block any task, gate or source. |
| O5 | If the reference font is proprietary, substitute the closest available font. |
| O6 | r/UpliftingNews (`https://www.reddit.com/r/UpliftingNews/`) is a preferred source of story links, ahead of Pozitivní zprávy. |
| O7 | The feed should not carry much news about seniors, pensions and similar topics. |
| O8 | Runtime OpenAI API spend is capped at $10 per month. |

The owner confirmed that the site is private, not public. An earlier "plan for public" answer is withdrawn.

### 3.2 Keeping a site on the internet private [R]

A Vercel address is reachable by anyone who has it, including crawlers. Full copies of other publishers' articles on an open address would stop being private use in practice. These defaults keep the owner's stated intent true and cost almost nothing to build:

- **Passphrase gate.** One passphrase that the owner shares with their friends, entered once per device, remembered in a long-lived first-party cookie. Every page and image route sits behind it. It can be switched off with one setting.
- **Hidden from search engines.** `noindex` header on every response and a `robots.txt` that disallows everything.
- **Source switch.** Each source has an on/off setting. Switching one off removes its articles from the site at the next cycle.
- **Attribution stays.** Publisher name, link to the original, photo credit and the translation notice are shown on every article, as the brief requires.
- **Source terms are noted, not enforced.** T-102 records each source's terms URL in one line. Nothing waits on it.

One sentence of plain caution, stated once: the publishers' terms in Section 2.3 do not grant this use, so the owner is accepting that risk knowingly; the gate and the handful of readers are what keep it small. If the site is ever opened to the public, the rights work returns and is outside this plan.

### 3.3 Whole articles: what that requires

- Feeds usually carry only a headline and a summary, so the worker fetches each accepted candidate's article page once and extracts the main text, headline, lead paragraph, lead image, captions, author and date with a readability-style extractor, plus per-source rules where needed.
- Only what an ordinary visitor is served is taken. Paywalls and logins are not bypassed; a paywalled source is simply not usable.
- Fetching is polite: one request per article, a descriptive user agent, per-source rate limits and back-off. `robots.txt` is honoured by default; a source that disallows fetching is listed in the report and the owner can override it per source.
- Extraction quality becomes a source-selection criterion: T-102 and T-103 measure how many articles per source extract cleanly.

### 3.5 r/UpliftingNews as a link source [C, per O6]

The subreddit is a list of links, not a publisher. That shapes the design:

- **The publisher is the linked site.** The article, its image, its credit and the source link all come from the linked page. Reddit is recorded as where the link was found; the article page may show a small "via r/UpliftingNews" note [R].
- **Many publishers, no per-site rules.** Extraction has to work generically. Links to paywalled sites, videos, social posts and image-only pages are skipped. A per-domain block-list handles sites that extract badly or are not credible.
- **Screening still applies.** The subreddit often carries rescue, illness-recovery and political stories that the brief excludes, so every link goes through the same editorial screening.
- **Votes are a signal, not a decision.** A post's score after a few hours can feed the interest rating and the choice of featured stories [R].
- **Access.** T-102 determines whether the public feed is enough at one request every 15 minutes or whether Reddit's official API is needed. If it is, registering the app is an owner step at G4, since it needs the owner's Reddit account.
- **Volume and language.** Daily link count is unknown and measured in T-103. Nearly everything is in English, so almost every story is translated; Czech sources are still worth adding for variety.
- T-102 may propose similar link sources of the same kind.

### 3.4 Visual reproduction [C]

- Target pixel-level fidelity of the Novinky.cz mobile interface; distinct Dobrovinky name and logo; no Novinky branding.
- Reproduce measurements (type scale, spacing, colours, ratios, layout). Do not copy Novinky's HTML, CSS, JavaScript, icons, logo or font files; the brief requires an independent reimplementation.
- Font: if the reference font cannot be used, take the closest openly available font and tune it with metric overrides (`size-adjust`, `ascent-override`, `descent-override`). Record it as an accepted difference (O5).
- Reference screenshots stay in a git-ignored directory and are never deployed.

## 4. Architecture [R]

### 4.1 Hosting: what Vercel can and cannot do

| Need | On Vercel's free plan | Consequence |
|---|---|---|
| Serve the Next.js site over HTTPS | Yes | Web runs on Vercel [C]. |
| Persistent SQLite file and local image files | No; functions have no durable disk [K] | A hosted database and a hosted file store. |
| Ingestion every 15 minutes | Scheduled jobs are limited to about once a day on the free plan [K, verify] | The worker runs somewhere else. |
| Long jobs (LLM calls, image processing) | Function time limits [K] | Same. |
| Password protection of the production address | Built-in protection of production addresses is limited on the free plan [K, verify] | The gate is implemented in the application (Section 3.2). |

**Recommended split:**

| Part | Where | Notes |
|---|---|---|
| Web | Vercel, free plan | Reads the database with a read-only credential. Has no OpenAI key. |
| Worker | The owner's existing machine, as a scheduled job (timer or container) | Outbound connections only. No port is opened and nothing on that machine becomes public. Holds the write credential and the OpenAI key. |
| Database | Hosted SQLite-compatible service (libSQL, for example Turso) | Keeps the brief's SQLite choice; local development uses a plain SQLite file. Fallback: hosted Postgres from the Vercel marketplace. Free-tier limits are [K] and are checked in T-106. |
| Images | Vercel Blob or an equivalent object store | The worker uploads ready-made sizes; pages link to them directly, so Vercel's on-demand image optimisation quota is not used. |

**Fallback if the existing machine is unsuitable (T-000 decides):** a scheduled GitHub Actions workflow runs the same worker. On a private repository the free minutes allow roughly an hourly run, not every 15 minutes [K, verify], so cadence would drop.

**Trade-off, stated plainly:** this has more moving parts than one server (three services instead of one). In exchange the server is never exposed to the internet and deployment of the site is a push. The web app is a standard Next.js project and the worker a plain Node command, so moving everything to the Hetzner server later is a configuration change, not a rewrite.

### 4.2 Stack

| Layer | Recommendation | Note |
|---|---|---|
| Web | Next.js (App Router), TypeScript | Pages are statically regenerated every few minutes and on a signal from the worker after it publishes. |
| Styling | CSS Modules with design tokens generated from the audit | Deviation from the brief's Tailwind proposal: matching a measured reference to the pixel is easier with explicit CSS values. Tailwind with a fully custom theme is an acceptable alternative. |
| Database | libSQL with a typed query layer and migrations | Same schema locally and hosted. |
| Worker | Node command-line program in the same repository | Scheduler, adapters, extraction, LLM calls, image processing. |
| Images | `sharp` in the worker | |
| Tests | Vitest (unit), Playwright (visual and end-to-end) | |

### 4.3 Data model (logical)

| Entity | Key fields |
|---|---|
| `publisher` | domain, display name, language, enabled (per-domain block-list), extraction notes |
| `source` | name, kind (news / link list / joke / image), feed URL, language, terms URL (information only), attribution text, polling interval, robots override, enabled |
| `source_item` | source, publisher, external ID, community score if any, canonical URL, fetched at, raw title, raw description, raw image URL, content hash; unique on (source, canonical URL) |
| `review` | source item, model, rubric version, scores, flags, decision, confidence, escalated, token counts |
| `article` | source item, category, state (held / scheduled / published / withdrawn), published at, source published at, featured until, image |
| `article_version` | article, language, role (original / translation), headline, perex, body, captions, translation model, fidelity check result |
| `image` | origin (publisher / stock / commons), source URL, creator, credit line, licence if known, stored URL, sha256, perceptual hash, width, height, focal point |
| `image_use` | image, article, used at, category |
| `joke` | source, source URL, attribution, text, sha256, normalised-text hash, fit result, screening result, state |
| `job_run` | job name, started, finished, outcome, counts, error |
| `llm_usage` | day, model, purpose, input, cached and output tokens, estimated cost |

### 4.4 Ingestion and feed

1. **Poll** each enabled source about every 15 minutes with conditional requests (`ETag`, `If-Modified-Since`), back-off and a timeout.
2. **Normalise and deduplicate**: canonical URL, title similarity against the last 14 days, same-story clustering across sources (keep the best source).
3. **Cheap pre-filter** before any LLM call: source category allow-list, keyword block-list for obvious exclusions, has an image candidate.
4. **Editorial screening** on headline and summary (Section 5). Default deny: anything unscored, errored or uncertain is not published.
5. **Fetch and extract** the whole article for accepted candidates (Section 3.3). A second, cheap screening pass on the full text catches stories whose body is worse than the headline. Failed or too-short extraction → held.
6. **Translate** the whole article to Czech; run fidelity checks.
7. **Image** selection (Section 7). No relevant image → the story is held, not published with a placeholder.
8. **Release** through a drip scheduler: accepted stories are published a few at a time between 06:00 and 23:00 Europe/Prague, with a minimum gap, so the site changes through the day instead of in bursts. The worker then signals the site to refresh.
9. **Order**: chronological by Dobrovinky publication time. A small featured block is recomputed hourly from the last 12 hours (score, image quality, category variety) and stays stable in between. No reshuffle per visit. The article page shows the source's own publication date.
10. **Failure**: a failed source, model, extractor or image step never removes published content and never lets an unreviewed story through. The feed stops growing and the status page shows why.

## 5. Editorial AI

### 5.1 Rubric and structured output

One call per candidate, JSON constrained by a schema, rubric text placed first in the prompt so it can be served from the prompt cache.

| Field | Type | Meaning |
|---|---|---|
| `stress` | 0–4 | How likely the story is to cause anxiety, anger or fear. 0 = none. |
| `core_subject_traumatic` | boolean | Central subject is a disaster, accident, violence, death, serious illness, crime, abuse or war, even with a happy ending. |
| `flags` | list | `political_conflict`, `outrage_bait`, `sensational`, `fear_clickbait`, `sponsored`, `health_claim`, `unverifiable`, `needs_context`, `not_news`. |
| `topic_tags` | list | Fine-grained topics, including `seniors_pensions`, used for the owner's taste rules and for variety. |
| `interest` | 0–4 | Would a curious adult enjoy this. |
| `credibility` | 0–4 | Publisher standing, named sources, plausibility. |
| `novelty` | 0–4 | Against the supplied list of recent headlines. |
| `category` | enum | Taxonomy fixed in T-401. |
| `image_ok` | boolean or null | Candidate image fits the subject and is not distressing (only when an image is supplied to a vision-capable model). |
| `decision` | publish / reject / uncertain | |
| `confidence` | 0–1 | |
| `reason` | short text | For the audit log, not for display. |

**Starting thresholds [R], tuned in T-404:** publish only if `core_subject_traumatic` is false, no blocking flag, `stress` ≤ 1, `interest` ≥ 3, `credibility` ≥ 3, `novelty` ≥ 2 and `confidence` ≥ 0.7. Stories in the grey band (`stress` = 2, or `confidence` 0.5–0.7, or decision `uncertain`) are escalated once to the stronger model. Still uncertain → reject.

**Sponsorship [C, D-047]:** The `sponsored` flag excludes advertising, paid placement and funder-controlled coverage. A disclosed grant with stated editorial independence remains eligible. Use the existing context and uncertainty flow when the available evidence is unclear. Compare grant-funded editorial reporting and paid placement in the offline replay before live activation. [Owner decision](DECISIONS.md)

**Owner taste rules [C, per O7]:** stories tagged `seniors_pensions` (pensions, retirement homes, senior care and similar) need `interest` = 4 to pass and are capped at one a day. A general variety rule keeps any single topic tag under about 15% of a day's stories [R]. The list of down-weighted topics is a setting the owner can extend.

### 5.2 Test set and targets

- **Golden set:** at least 200 real candidates from the T-103 sample and additional verified originals and saved publisher captures under D-034, including at least 60 hard negatives (rescue stories, illness recoveries, "good news" about wars or disasters, political wins). The LLM proposes labels; the owner is invited to review about 50 of them, since the taste being modelled is the owner's. If the owner does not, the proposed labels stand and the ledger says so.
- **Targets [R]:** zero accepted items from the hard-negative subset; stressful items leaking through ≤ 2% overall; at least 70% of good items accepted. When the two conflict, tighten. Quality outranks volume [C].
- Any change to prompt, thresholds or model re-runs the whole set and stores the result.

### 5.3 Factuality and translation safeguards

- The model translates the whole article; it does not summarise, shorten, rewrite or "improve" tone. Headlines are translated, not re-angled.
- Deterministic check on every article: numbers, dates, units and proper names in the Czech version must appear in the source version; paragraph counts must match.
- LLM fidelity check on every article with the cheap model; anything it flags is re-checked once by the stronger model. Still failing → held.
- The original version is always the extracted source text, never a back-translation [C].
- Translation happens at ingestion; toggling language makes no model call [C].
- The article page states that the Czech text is a machine-assisted translation and names the publisher with a link [C].
- Failed or missing translation: a Czech-source article is unaffected; a foreign article is held.

### 5.4 Runtime cost

Assumptions: 300 candidates a day reach the LLM after pre-filtering; about 2,000 input tokens each (1,200 of them a rubric prefix that may be served from cache) and 200 output tokens; 10% escalated; 50 whole articles published a day at about 1,500 tokens each. Ranges run from fully cached to uncached prefix.

| Step | Model | Per day | Per month |
|---|---|---|---|
| Screening, 300 items | `gpt-6-luna` | $0.06–0.09 | $1.7–2.7 |
| Escalations, 30 items | `gpt-6.1-terra` | $0.06–0.09 | $1.7–2.7 |
| Translation, 50 whole articles | `gpt-6-luna` | about $0.07 | $2.1 |
| Fidelity checks, 50 articles plus re-checks | `gpt-6-luna`, then `gpt-6.1-terra` | about $0.06 | $1.8 |

Expected total **about $7–10 per month** at 300 candidates a day; roughly $11–15 at 600. The upper figures are above the brief's illustrative $2–10. The stronger model is the main cost, so the escalation rate is the lever. Controls [R]: a monthly budget limit set by the owner on the API project; an application-level daily token budget that pauses ingestion when exhausted; prompt caching; the pre-filter; a tighter grey band; batch pricing for non-urgent work such as joke screening. T-404 compares `gpt-6-luna`, `gpt-5.6-luna` and `gpt-6.1-terra` on the golden set, including Czech translation quality, before any model is fixed. **No API key is created or used before Gate G3.**

## 6. Jokes in the ad slots

**Fit rules are calibrated once, then applied as plain text checks [C].**

1. T-101 measures every ad format in the Novinky mobile feed at each target width: outer box, inner padding, position in the card sequence.
2. T-203 builds the joke card in that exact box and fixes: font, size, line height, text box width at the narrowest supported viewport, line budget after the attribution line.
3. Calibration produces a small rules file: maximum characters, maximum unbroken word length, no hard line breaks, allowed line count, and a per-glyph advance-width table for the card font with a 3% safety margin.
4. T-204 implements a deterministic validator: greedy word-wrap simulation using the width table at the narrowest width; pass only if lines ≤ budget and every simple limit holds. No browser, no LLM.
5. Playwright verifies the rules against boundary fixtures (Czech diacritics, wide glyphs, long words, exactly-at-limit texts) during development and after any change to card size, font or breakpoints. Never per joke.

**Sourcing [C, per O3 and O4]:** collect short jokes from Alík.cz and other Czech joke sites by polite fetching (low rate, one pass, then occasional top-ups), keep the source link for the attribution line, and store them in the project database. No permission request is sent. T-104 picks the sites and reports how many jokes pass the fit rules per source. An LLM may screen for appropriateness and quality; it never writes or shortens jokes [C].

**Pool and rotation [R]:** target 200–500 approved jokes. Rotation is computed, not recorded: the jokes for a page are picked from a seeded shuffle of the pool by time bucket (about ten minutes) and slot number. A page never shows the same joke twice, consecutive buckets show different jokes, and a joke does not return until most of the pool has been shown. This keeps pages cacheable on Vercel with no database writes on a visit. Slot positions follow the measured reference, not the "one per six to eight cards" guess. Empty pool → the slot renders a neutral house card of identical size; no layout shift.

## 7. Images

**Selection order [R]:**

1. The article's own lead image from the publisher (Open Graph or first content image), copied to the file store, with the publisher's photo credit. It is the most relevant picture and keeps the feed varied.
2. If it is missing, too small or unsuitable: a picture from a locally indexed pool of stock and open images (Pexels, Wikimedia Commons; Unsplash through its API if needed).
3. Nothing suitable → hold the story.

Novinky's own pictures are reference material for style, crops and subject coverage; articles use their own publishers' pictures.

**Controls [R]:**

- Store per image: source URL, creator, credit, licence if known, sha256, perceptual hash, focal point.
- Duplicate detection: normalised URL, sha256, and perceptual-hash distance (start at Hamming ≤ 8 on a 64-bit hash, tune in T-303).
- Reuse: an image appears at most once among the 40 most recent feed cards; pool images have a 30-day cooldown; a publisher's image belongs to its own story only.
- The image attached to a published article never changes afterwards [C].
- Pool images are captioned "Ilustrační foto" and must not imply that a depicted person or place is the subject.
- Images that the screening model marks distressing are rejected even when the text passes.
- Crops match the reference aspect ratios from T-101, centred on the focal point.
- T-105 reports image coverage and repetition on the T-103 sample before the pipeline is built.

## 8. Codex orchestration

### 8.1 Agent profiles

Files go in `.codex/agents/` in the project. Names are prefixed so they cannot collide with built-in or personal agents.

| Profile | Model | Effort | Use for | Fallback |
|---|---|---|---|---|
| hub (main session) | `gpt-6.2-sol` | `medium` | Queue, dispatch, integration, ledger, gates. `high` only for milestone integration. | `gpt-6.1-sol` medium |
| `dv_routine` | `gpt-6-luna` | `high` | Scaffolding, fixtures, unit tests, validators, docs, mechanical refactors | `gpt-6.1-terra` low |
| `dv_visual` | `gpt-6.1-terra` | `high` | Reference audit, pixel-level UI, screenshot comparison | `gpt-6.2-sol` high |
| `dv_researcher` | `gpt-6.1-terra` | `medium` | Source and provider research; written reports | `gpt-6.2-sol` medium |
| `dv_builder` | `gpt-6.2-sol` | `medium` | Ingestion, storage, pipeline, integration code | `gpt-6.1-sol` medium |
| `dv_reviewer` | `gpt-6.2-sol` | `high` | Independent review of a finished work package before integration; hard debugging | `gpt-6.1-sol` high |
| `dv_architect` | `gpt-6.2-astra` | `high` | Architecture record, data model, security review, deployment plan | `gpt-6.2-sol` `xhigh` |

Astra's availability on Plus is unconfirmed [X]. If it is absent, T-001 writes the fallback into the file and the ledger says so. The positioning of Terra for vision work is [S]; phase zero and T-101 will show whether it holds.

### 8.2 Configuration templates

Agent file, one per profile (fields verified [V]; adapt the instructions per role):

```toml
# .codex/agents/dv_visual.toml
name = "dv_visual"
description = "Dobrovinky visual worker: reference audit, pixel-level UI and screenshot comparison."
model = "gpt-6.1-terra"
model_reasoning_effort = "high"
developer_instructions = """
You are a worker on the Dobrovinky project. Do only the task you were given.
Read AGENTS.md, the plan section for your task ID, and the files named in your handoff.
Do not deploy, change infrastructure, purchase anything, call paid APIs, or edit files outside your stated scope.
Do not spawn further agents.
Do not copy code, assets or fonts from the reference site; reproduce measurements only.
Finish with the standard result block from the plan, Section 8.5. Do not declare the task integrated.
"""
```

Session limits (key verified [V]; whether a project-level `.codex/config.toml` is honoured in this installation is [X] — if not, add the key to the user-level file without touching anything else in it):

```toml
[agents]
max_concurrent_threads_per_session = 2
```

Two concurrent workers is the recommended ceiling on Plus. Use one when both ready tasks need Sol.

### 8.3 Phase zero — smoke test (tasks T-000 to T-002)

Pass criteria, all recorded in the ledger:

1. From the hub, two harmless workers are spawned with different profiles (`dv_routine` and `dv_visual`), each with a read-only task of a few minutes (for example: list the headings of the brief; describe a supplied screenshot).
2. **The owner confirms on their own screen** where the two threads appear in the Codex app — left navigation or a subagent view — and that each can be opened and followed. The hub must not answer this on the owner's behalf.
3. The effective model and effort of each worker are confirmed from available metadata (thread details, `/subagents`, session logs). If the app shows nothing, record "requested, not observable".
4. Results return to the hub; the hub dispatches a follow-up task with no manual session creation.
5. Recorded: thread identifiers, how threads were titled, whether a worker could spawn a sub-worker (it should not), Codex version, plan, the models actually offered.

If any of 1, 2 or 4 fails, stop and report to the owner before substantive work. Options to present, in order: the native subagent view if it satisfies the owner; the documented app-server on the same host, only after checking visibility, authentication and plan implications; manual sessions per work package using prompts generated by the hub. No custom orchestration service without approval.

### 8.4 Hub startup prompt

```text
You are the hub for the Dobrovinky project. Read, in this order: AGENTS.md if present,
Dobrovinky_project_brief_v6.md, Dobrovinky_implementation_plan_v2.md, and the ledger if it exists.
The owner decisions in plan Section 3.1 override the brief where they differ.

Your job is coordination, not routine implementation. Execute the plan's tasks in dependency
order by delegating each one to a native Codex subagent that uses the custom agent profile
named in the task (.codex/agents/dv_*.toml). Spawn the profile by name; never ask a worker to
act as a different model. Start each worker's message with "[T-xxx] <task title>".

Rules:
- Start with T-000, T-001 and T-002 yourself. Do not dispatch any other task until the
  phase-zero criteria in plan Section 8.3 pass and the owner has confirmed thread visibility.
- At most 2 workers at once. Never run two workers that write the same files; serialise them
  or use separate git worktrees/branches.
- Give each worker: task ID, objective, scope and out-of-scope, files to read, deliverables,
  acceptance checks, and the result format from plan Section 8.5.
- When a worker returns: check its evidence, run the validation yourself, have dv_reviewer
  review packages marked "review: yes", integrate, then update the ledger. You are the only
  writer of the ledger.
- At most 2 retries per task, each with a changed instruction. Then mark it blocked and stop.
- The only gates are G0, G2, G3 and G4. Stop and ask the owner there, and before: any
  spending, creating any account, API key use, destructive change, change to an unrelated
  service, or removing the passphrase gate.
- Content rights and licences are not a gate (owner decision O4). Record each source's terms
  URL for information and continue. Do not send permission requests.
- Never write secrets into the repository, the plan, the ledger or a worker prompt.
- If a model is unavailable or a usage limit is reached, record the fallback or pause. Do not
  quietly do the work yourself and do not claim a model that was not used.
- Other product requirements change only with the owner's explicit approval.

Begin by reporting what you found in T-000 and what you propose to dispatch first.
```

### 8.5 Worker handoff and result formats

Handoff (hub → worker):

```text
[T-xxx] <title>
Objective: <one sentence>
Read first: <files, plan sections>
In scope: <...>      Out of scope: <...>
Deliverables: <files or artifacts>
Acceptance: <checks the hub will run>
Constraints: no deploy, no paid calls, no new agents, no secrets, stay in scope.
Return the standard result block.
```

Result (worker → hub):

```text
RESULT T-xxx: done | partial | blocked
Changes: <files created or changed, or "none">
Validation: <commands run and their outcome, or evidence gathered>
Findings: <facts the hub needs, with sources>
Risks: <what is not verified>
Blockers / questions: <or "none">
```

### 8.6 Progress ledger

One Markdown file at the repository root (proposed name `LEDGER.md`), written only by the hub, one row per task plus a dated decisions and deviations log underneath.

| Column | Content |
|---|---|
| Task | ID and title |
| Deps | Task IDs and gates |
| Status | `todo` / `ready` / `running` / `review` / `done` / `blocked` / `skipped` |
| Profile | Agent profile requested |
| Model (requested → effective) | Effective only where observable; otherwise "not observable" |
| Thread | Identifier or link where available |
| Branch / commit | If used |
| Evidence | Tests run, artifact paths |
| Blocker / next action | |
| Updated | Date |

On resume after an interruption or quota pause, the hub reads the ledger, verifies `running` rows against the repository, and continues without redoing `done` rows.

### 8.7 Is Plus enough?

Probably, with patience. The plan has about 35 work packages. The visual packages are the expensive ones because they iterate on screenshots. Spread over two to four weeks, with Luna doing the routine third and no more than two workers at a time, the published ranges suggest the plan fits. Compressing it into a few days will hit the five-hour and weekly windows. The hub should pause rather than buy credits; buying credits needs the owner's approval.

## 9. Model routing matrix

| Work area | Profile | Model, effort | Why |
|---|---|---|---|
| Reference-site analysis | `dv_visual` | `gpt-6.1-terra`, high | Needs to read screenshots and measure. |
| Frontend and visual work | `dv_visual` | `gpt-6.1-terra`, high | Fidelity is the top requirement; compare images repeatedly. |
| Source, joke and image research | `dv_researcher` | `gpt-6.1-terra`, medium | Reading and careful writing; little code. |
| Ingestion, extraction and storage | `dv_builder` | `gpt-6.2-sol`, medium | Well-specified backend work with some design judgement. |
| Editorial and translation pipeline | `dv_builder`, design by `dv_architect` | `gpt-6.2-sol` medium; `gpt-6.2-astra` high | Rubric and thresholds are judgement-heavy; the service code is not. |
| Routine tests, fixtures, validators | `dv_routine` | `gpt-6-luna`, high | Cheap, plentiful quota, tightly specified. |
| Integration and debugging | `dv_builder`, escalate to `dv_reviewer` | `gpt-6.2-sol`, medium → high | Escalate only when a first attempt fails. |
| Code review before integration | `dv_reviewer` | `gpt-6.2-sol`, high | A second, independent read. |
| Architecture, deployment and security review | `dv_architect` | `gpt-6.2-astra`, high (fallback Sol `xhigh`) | Few packages, high cost of error. |
| Runtime inference (separate bill) | — | `gpt-6-luna`; `gpt-6.1-terra` for escalation | See Section 5.4. |

Three separate things, three separate budgets: **planning** (this document, Anthropic), **implementation and review** (Codex on the Plus plan), **runtime inference** (OpenAI API, pay per token).

## 10. Roadmap and tasks

Validation commands are named once in T-003 (proposed script names: `lint`, `typecheck`, `test`, `test:visual`, `test:e2e`) and referred to below by those names.

Defaults that apply to every task unless its block says otherwise:

- **Dispatch when** every dependency is `done` in the ledger and every gate before it has passed.
- **Model, effort and fallback** are those of the named profile in Section 8.1. A second profile in brackets is the task-level fallback if the first is unavailable or fails twice.
- **Worker prompt** is the handoff template in Section 8.5 filled from the task block. "Prompt core" adds wording that must not be lost.
- **Context for the worker:** `AGENTS.md`, this task block and the plan sections it cites, the brief sections on the same subject, and the deliverables of its dependencies. Nothing else, and never secrets.
- **Validation:** `lint`, `typecheck` and `test` must pass for any task that changes code, plus the checks listed under Acceptance. A task is done when the hub has re-run these itself, the review (where marked) has no open finding, and the ledger row is updated.
- **Repository paths** are chosen by T-003 and T-106, not by this plan.

### Gates

Four gates, each for something only the owner can do or see. Nothing else stops the hub.

| Gate | After | The owner does or confirms |
|---|---|---|
| **G0** | T-002 | Worker threads are visible and usable in the app; fallback if not. |
| **G2** | T-207 | The prototype feels like Novinky on the owner's phone. |
| **G3** | T-401 | Provides an OpenAI API key with the monthly budget limit set to $10 on the API project (O8). |
| **G4** | T-504 | Provides or creates the Vercel project, the hosted database and the file store, and the passphrase; approves the worker job on the existing machine. |

### Phase 0 — Bootstrap and orchestration proof

**T-000 · Environment discovery**
- Objective: establish the real execution and deployment constraints. Deps: none. Run by: hub, no delegation.
- Scope: read brief, plan and any existing instructions; Codex version, plan, models offered, config locations; repository state; from already-available context, whether the existing machine can run a scheduled Node or container job with outbound internet access (OS, CPU, RAM, disk, Docker, scheduler). Read-only commands only.
- Deliverable: an environment findings document containing no credentials, keys or tunnel secrets.
- Acceptance: every assumption in Sections 4.1 and 8 is marked confirmed, wrong or unknown. Nothing on the machine changed.

**T-001 · Install agent profiles and limits**
- Deps: T-000. Run by: hub.
- Scope: create the six `.codex/agents/dv_*.toml` files from Section 8.1 (the hub is the main session and has no file); map unavailable models to fallbacks; set the concurrency limit at the narrowest scope that works; leave unrelated user settings untouched.
- Acceptance: files parse; Codex lists the custom agents; a diff of user-level config shows only the intended key, if any.

**T-002 · Phase-zero smoke test** → **G0**
- Deps: T-001. Run by: hub with two workers (`dv_routine`, `dv_visual`).
- Scope and acceptance: Section 8.3.

**T-003 · Repository scaffold**
- Deps: G0. Profile: `dv_routine` (fallback `dv_builder`); simple and fully specified. Thread: `[T-003] Repository scaffold`. Review: no.
- Scope: Next.js and TypeScript project that builds on Vercel, plus a worker entry point; lint, type-check, Vitest, Playwright, the five script names; `.gitignore` covering secrets, local database files, images and reference captures; an `AGENTS.md` stating project rules (scope discipline, no secrets, no copying from the reference, result format); the empty ledger.
- Acceptance: `lint`, `typecheck`, `test` pass on a clean checkout; a placeholder page renders.
- Prompt core: "Create the scaffold described in plan T-003. Add no features. Report the exact commands behind each script name."

### Phase 1 — Reference audit and feasibility (run in parallel)

**T-101 · Novinky mobile reference audit**
- Deps: T-003. Profile: `dv_visual` (fallback `dv_reviewer`); needs vision. Thread: `[T-101] Reference audit`. Review: yes.
- Scope: home feed, one category page, one article page, the menu. Viewports 360, 375, 390, 412 and 430 px wide, plus 768 and 1280. Normal human-rate page loads only; no crawling. For each component: bounding box, margins, padding, font family, size, weight, line height, colours, borders, image aspect ratio and crop behaviour. Every ad format in the feed: rendered size at each width, position in the sequence, surrounding spacing. Identify the fonts. Record sticky and scroll behaviour.
- Consent dialog: Novinky is expected to show one [K], and the answer changes which ads render. The hub asks the owner once how to answer it in a throwaway browser profile. Meanwhile the worker continues with everything that does not need rendered ads and measures the reserved ad containers.
- Deliverables: git-ignored screenshots; a machine-readable reference spec (tokens plus per-component geometry); a component inventory; an ad-slot table; a font finding with the proposed substitute.
- Acceptance: every component visible in the feed and article screenshots appears in the inventory with measurements at all five mobile widths; ad-slot table complete; no reference code, assets or fonts in the repository.
- Prompt core: "Measure, do not copy. Produce the reference spec and inventory in plan T-101."

**T-102 · News source selection and extraction feasibility**
- Deps: G0. Profile: `dv_researcher` (fallback `dv_builder`). Thread: `[T-102] News sources`. Review: yes.
- Scope: r/UpliftingNews first (Section 3.5): access method and limits, links per day, which publisher domains it most often links to, share that is paywalled or not an article, extraction success on 30 linked articles. Then the brief's sources (Pozitivní zprávy at low priority, O6) and at least fifteen further candidates across the brief's categories, including Czech ones. For each: feed URL, language, update rate, typical topics, whether the whole article is served to an ordinary visitor (no paywall), how cleanly it extracts on ten sample articles, lead-image availability, `robots.txt` stance, and the terms URL in one line for the record. Verify the Novinky daily-volume figure from its public feed as a benchmark only.
- Deliverables: a ranked source list for T-103 and T-302; per-source extraction notes.
- Acceptance: every candidate has feed, extraction result and image result, or is marked unusable with the reason. No permission requests are drafted or sent (O3).

**T-103 · Feed sampling harness and 7-day measurement**
- Deps: T-003, source list from T-102 (start with what is known, add later). Profile: `dv_routine` (fallback `dv_builder`). Thread: `[T-103] Feed sampling`. Review: no.
- Scope: a small script that polls candidate feeds every 15 minutes and stores item metadata (title, link, date, description, image URL, category) locally. Run it for seven days wherever Codex already runs. A report script: items per day per source, share with images, duplicates across sources, language mix.
- Acceptance: seven consecutive days of data; the report runs.
- Note: this runs in the background while Phase 2 proceeds. Its numbers feed T-105, T-401 and the daily-volume decision. The 40–60 a day target is tested here, not assumed [C].

**T-104 · Joke sources and collection approach**
- Deps: G0. Profile: `dv_researcher`. Thread: `[T-104] Joke sources`. Review: yes.
- Scope: Alík.cz and at least four other Czech joke sites. For each: how jokes are listed, how to fetch them politely, typical length, how family-friendly, rough count of short jokes, what the attribution line should say. A sample of 100 jokes per source for calibration fixtures.
- Acceptance: at least five sources assessed; an estimate of how many jokes would pass provisional limits (for example ≤ 220 characters, no line breaks), to be redone with real rules after T-204. No permission requests (O3).

**T-105 · Image feasibility**
- Deps: T-102 draft; first days of T-103. Profile: `dv_researcher`. Thread: `[T-105] Image sources`. Review: yes.
- Scope: on the T-103 sample, measure how often a usable publisher lead image exists (size, ratio, relevance); for the remainder, how often Pexels or Wikimedia Commons has a relevant match by category; expected repetition. Note each provider's access method and attribution format.
- Acceptance: coverage and repetition figures; a recommended fallback order; expected share of stories held for lack of an image.

**T-106 · Architecture decision record and data model**
- Deps: T-000, T-101, T-102, T-104, T-105. Profile: `dv_architect`. Thread: `[T-106] Architecture record`. Review: yes. Not a gate: the hub informs the owner and proceeds.
- Scope: confirm or revise Section 4 against real findings; read the current free-plan limits of Vercel, the chosen database and the file store, and size them against 50 articles and about 250 image files a day with a retention policy; decide where the worker runs; final schema; module boundaries and the interfaces Phase 3 and 4 workers build against; how the worker signals the site to refresh; backup approach.
- Acceptance: every [U] and every [K] in Section 4 is resolved with evidence; projected usage fits the free limits or the overage is stated for the owner.

### Phase 2 — Static mobile prototype

All Phase 2 tasks use sample data in fixtures, no network and no LLM. Serialise tasks that touch shared style files.

**T-201 · Tokens, page shell, header and navigation**
- Deps: T-101. Profile: `dv_visual`. Thread: `[T-201] Shell and tokens`. Review: yes.
- Scope: generate design tokens from the reference spec; page shell, header with the Dobrovinky logo and tagline, navigation, footer; font choice per Section 3.4.
- Acceptance: geometry within ±1 px of the reference spec at five widths; typography and colour tokens identical to the spec, or listed as accepted differences.

**T-202 · Feed cards and sections**
- Deps: T-201. Profile: `dv_visual`. Thread: `[T-202] Feed cards`. Review: yes.
- Scope: every card type in the inventory (lead, standard, compact, section blocks, dividers), with at least 40 fixture articles and varied sample images.
- Acceptance: same thresholds as T-201 per component; image aspect ratios exact; no layout shift while images load.

**T-203 · Joke card and fit calibration**
- Deps: T-202, samples from T-104. Profile: `dv_visual`. Thread: `[T-203] Joke card calibration`. Review: yes.
- Scope: joke card in each measured ad box, with attribution line; calibration fixtures; the rules file from Section 6 step 3.
- Acceptance: at every target width each boundary fixture that the rules accept fits with no overflow, clipping, scrolling or font shrink; each fixture just over the limit is rejected by the rules; slot dimensions equal the reference.

**T-204 · Deterministic joke-fit validator**
- Deps: T-203. Profile: `dv_routine`. Thread: `[T-204] Joke fit validator`. Review: no.
- Scope: pure function and unit tests implementing Section 6 step 4, reading the rules file.
- Acceptance: unit tests cover every boundary fixture; agreement with the browser result on all fixtures; no browser or network dependency.

**T-205 · Article page and language switch**
- Deps: T-201. Profile: `dv_visual`. Thread: `[T-205] Article page`. Review: yes.
- Scope: whole-article layout from the reference; text control near the headline in the form `Jazyk článku: Čeština | Originál (angličtina)` with the language name filled in; switching swaps headline, perex, body and captions in place; translation notice; publisher name and a separate source link; no switch for Czech originals.
- Acceptance: the checks in brief Section 4.2, run as Playwright tests on fixtures in English, German and French, at 360 px, including a failed-translation fixture; control reachable by keyboard and screen reader; tap targets at least 44 px high; no network request on toggle.

**T-206 · Visual regression suite**
- Deps: T-202, T-205. Profile: `dv_routine` with thresholds set by `dv_visual`. Thread: `[T-206] Visual tests`. Review: yes.
- Scope: three layers. (1) Spec comparison: computed styles and boxes of our components against the reference spec. (2) Transplant comparison, local only: render a card with the same text and picture as a captured reference card and compare the cropped screenshots. (3) Own-baseline snapshots for regressions.
- Acceptance [R]: layer 1 — geometry ±1 px, type and colour exact; layer 2 — at most 1.5% differing pixels per component with anti-aliasing tolerance, relaxed for text if a substitute font is in use; layer 3 — stable across three consecutive runs.

**T-207 · Tablet and desktop pass** → **G2**
- Deps: T-206. Profile: `dv_visual`. Thread: `[T-207] Responsive pass`.
- Scope: behaviour at 768 and 1280 against the reference; a written list of accepted differences; a preview the owner can open on a phone (a Vercel preview deployment of the static prototype is the natural choice once G4's Vercel project exists; otherwise a local preview).
- Acceptance: the owner's verdict at G2.

### Phase 3 — Data layer and ingestion

Phase 3 starts after T-106. It does not wait for G2.

**T-301 · Schema, migrations and data access**
- Deps: T-106. Profile: `dv_builder`. Thread: `[T-301] Database`. Review: yes.
- Acceptance: migrations apply to an empty local database and roll forward from the previous version; uniqueness and foreign keys enforced; unit tests for each access function; the web side uses read-only access.

**T-302 · Source adapters, scheduler and article extraction**
- Deps: T-301, T-102. Profile: `dv_builder`. Thread: `[T-302] Ingestion`. Review: yes.
- D-046 follow-up adds operator-initiated Chrome uploads to the existing D-025 inbox. D-048 authorizes activating the isolated intake endpoint on Hetzner. Verify TLS, strict request validation, socket ingress, queue permissions and rollback. D-045 still governs daily editorial processing and publication. [Upload runbook](ops/ingestion/README.md#authenticated-chrome-upload)
- Scope: Section 4.4 steps 1–3 and 5; Section 3.3.
- Owner addition D-025: import operator-uploaded publisher URLs into the shared RSS article pool, with batch provenance and ordinary publication checks. [Inbox runbook](ops/ingestion/README.md#uploaded-publisher-link-inbox)
- Acceptance: tests on recorded feed and article-page fixtures including malformed, empty, duplicate, paywalled and timed-out cases; a failed source leaves others unaffected; second run on the same fixtures inserts nothing; extracted text matches hand-checked expectations on at least three articles per enabled source.

**T-303 · Image pipeline**
- Deps: T-301, T-105. Profile: `dv_builder`. Thread: `[T-303] Images`. Review: yes.
- Scope: Section 7, including upload of ready-made sizes to the file store.
- Acceptance: tests show an exact and a near-duplicate are detected; cooldown and the 40-card rule hold on a simulated month; credit is always stored; a story with no suitable image ends in `held`.

**T-304 · Joke collection, pool and rotation**
- Deps: T-301, T-204, T-104. Profile: `dv_builder`. Thread: `[T-304] Jokes`. Review: yes.
- Acceptance: only jokes passing the validator are eligible; exact and near-duplicates removed; no repeat within a page; over a simulated week with a 300-joke pool, consecutive time buckets never show the same joke in the same slot and no joke returns before most of the pool has been shown; serving a page writes nothing to the database; empty pool renders the house card.

**T-305 · Feed assembly and release scheduling**
- Deps: T-301. Profile: `dv_builder`. Thread: `[T-305] Feed assembly`. Review: yes.
- Scope: Section 4.4 steps 8–9; joke slots at measured positions.
- Acceptance: deterministic output for a fixed clock and database; two visits within the same hour see the same order plus any new items on top; featured block changes only at its recompute time.

**T-306 · Connect the interface to the database**
- Deps: T-207 (code, not the gate), T-303, T-304, T-305. Profile: `dv_builder`. Thread: `[T-306] UI on live data`. Review: yes.
- Acceptance: the whole visual suite passes on database-backed fixtures; pages render with an empty database, a single article and 500 articles; pages regenerate on the worker's refresh signal.

**T-307 · Passphrase gate and search-engine exclusion**
- Deps: T-003. Profile: `dv_routine` (fallback `dv_builder`). Thread: `[T-307] Access gate`. Review: yes.
- Scope: Section 3.2. Passphrase compared against a stored hash; cookie is HTTP-only and secure; one setting turns the gate off.
- Acceptance: without the cookie every page and image route returns the passphrase page; with it, the site; `noindex` header and disallow-all `robots.txt` present on every response.

### Phase 4 — Editorial AI

**T-401 · Rubric, schema, prompt and golden set** → **G3**
- Deps: T-103 complete. Profile: `dv_architect` (fallback `dv_reviewer`). Thread: `[T-401] Editorial rubric`.
- Scope: Sections 5.1–5.2; the category taxonomy; the labelled set, with a 50-item review sheet offered to the owner.
- Acceptance: schema validates; set has ≥ 200 items and ≥ 60 hard negatives.

**T-402 · Screening service, budget guard and evaluation harness**
- Deps: T-401, T-302. Profile: `dv_builder`. Thread: `[T-402] Screening service`. Review: yes.
- Scope: model client behind an interface with a recorded-response mode; schema-validated outputs; one escalation; the second pass on full text; default deny on any error; daily token budget; usage logging; a command that scores a model and prompt against the golden set.
- Acceptance: all tests run offline on recorded responses; invalid model output, timeout and exhausted budget each end in "not published"; the key is read from the environment and never logged.
- Cost: no live calls in this task.

**T-403 · Translation and paired versions**
- Deps: T-402. Profile: `dv_builder`. Thread: `[T-403] Translation`. Review: yes.
- Scope: Section 5.3; long articles translated in paragraph-aligned chunks.
- Acceptance: a fixture with an altered number fails the deterministic check; paragraph counts match; original text is identical to the extracted source; failed translation holds the article.

**T-404 · Model comparison and threshold tuning**
- Deps: T-402, T-403, **G3**. Profile: `dv_researcher`, sign-off by `dv_architect`. Thread: `[T-404] Model evaluation`.
- Scope: run the golden set on the candidate runtime models; Czech translation spot checks on 30 whole articles; choose models and thresholds; measured cost per 1,000 candidates and per translated article.
- Acceptance: Section 5.2 targets met, or a written shortfall with options; projected monthly cost inside the approved cap.
- Cost: the first live API spend. A few dollars at most; the hub states the expected figure before starting.

**T-405 · Joke screening**
- Deps: T-304, G3. Profile: `dv_routine`. Thread: `[T-405] Joke screening`.
- Scope: one-off appropriateness and quality pass over the pool at batch prices.
- Acceptance: no joke text altered by the model; rejected jokes retained with a reason.

### Phase 5 — Integration, operations and deployment

**T-501 · End-to-end and failure tests**
- Deps: T-306, T-403. Profile: `dv_builder`. Thread: `[T-501] End to end`. Review: yes.
- Acceptance: a 14-hour recording of publisher feeds (56 quarter-hour slots, per [D-024](DECISIONS.md)) runs through the whole pipeline offline and produces a feed that passes the visual suite. Injected failures (source down, model down, extractor failure, file store down, database unreachable, corrupt feed) must keep unreviewed stories private and preserve published stories. The December 3–4 capture meets the duration requirement. [Verified replay and release coverage](docs/tasks/T-501-offline-replay.md#verified-14-hour-replay-2026-12-04)

**T-502 · Operations**
- Deps: T-501. Profile: `dv_builder`. Thread: `[T-502] Operations`. Review: yes.
- Scope: a status page behind the gate (last successful run per job, stories published today, held and rejected counts with reasons, joke pool size, image holds, tokens and cost today and this month, usage against free-plan limits); a "withdraw this article" control; worker logs with rotation; nightly database export to the worker machine with a tested restore; retention for raw items and old images.
- Acceptance: restore demonstrated on a copy; status page reflects an injected failure within one cycle.

**T-503 · Security review**
- Deps: T-502, T-307. Profile: `dv_architect`. Thread: `[T-503] Security review`.
- Scope: secrets handling (the site holds no write credential and no OpenAI key), dependency audit, HTTP headers, fetch safety for remote pages and images (no requests to internal addresses, size and type limits), sanitising of extracted article HTML before display, the gate, the refresh-signal endpoint's secret; no reference assets in the build.
- Acceptance: no open high-severity finding.

**T-504 · Deployment plan** → **G4**
- Deps: T-503, T-106. Profile: `dv_architect`; executed later by the hub only. Thread: `[T-504] Deployment plan`.
- Scope: the Vercel project and its environment settings; database and file-store setup; the worker's scheduled job on the existing machine (what is installed, what runs, how it is stopped and removed); which secrets live where; step-by-step rollout and rollback; a list of what the owner must do personally (create or connect accounts, enter secrets, choose the passphrase).
- Acceptance: the owner completes their steps at G4. Dry run against a preview deployment and a test database passes.

**T-505 · Deployment and 7-day soak**
- Deps: G4. Run by: hub. No worker receives secrets.
- Acceptance: the definition of done in Section 12.

### Dispatch order at a glance

```text
T-000 → T-001 → T-002 ─G0→ T-003 ─┬→ T-101 ─────────────┐
                                  ├→ T-102 → T-105 ─────┤
                                  ├→ T-103 (7 days) ────┼→ T-106
                                  ├→ T-104 ─────────────┘
                                  └→ T-307
T-101 → T-201 → T-202 → T-203 → T-204
        T-201 → T-205 ;  T-202 + T-205 → T-206 → T-207 ─G2
T-106 → T-301 → T-302, T-303, T-304, T-305 → T-306
T-103 → T-401 ─G3 ;  T-402 → T-403 → T-404 ; T-405
T-306 + T-403 → T-501 → T-502 → T-503 → T-504 ─G4→ T-505
```

Phase 1 research and Phase 2 visual work are the natural parallel pair. Only G0 holds everything; G2, G3 and G4 each hold only the work that depends on them.

## 11. Open decisions and risks

### Questions for the owner

None are open. The hub tunes candidate volume and escalation rate to stay under the $10 cap (O8); if the Section 5.2 quality targets cannot be met inside it, T-404 reports the shortfall with options instead of exceeding the cap.

Settled and removed from this list: the API cap (O8, formerly D3), access and hosting (O1), article scope (O2, formerly D2), permission requests including Alík (O3, formerly D4), font substitution (O5, formerly D5), domain (not needed now, formerly D6).

### Assumptions made without asking

- "Private use" means the passphrase gate and search-engine exclusion are on by default (Section 3.2).
- Czech time zone and a 06:00–23:00 publishing window.
- The owner and one or two friends as readers; no accounts, comments, analytics or search in the first version. Category pages yes.
- The worker runs on the existing machine if T-000 finds it suitable.
- The owner will spend well under an hour in total on: phase-zero confirmation, a look at the prototype on a phone, the API key, and the account steps at G4.

### Risks

| Risk | Likelihood | Effect | Response |
|---|---|---|---|
| Free-plan limits of Vercel, the database or the file store are too small for 50 articles and their images a day | Medium | Cost or a forced move | T-106 sizes it before building; image retention; the stack moves to the Hetzner server without a rewrite |
| Article extraction is unreliable on some sources | Medium–high | Broken or partial articles | Measured per source in T-102; per-source rules; failed extraction is held, never published |
| Too few suitable stories for a lively feed | Medium | Thin feed | Measure in T-103; widen the source list; accept a lower daily count [C: quality over quantity] |
| Subagent threads not visible the way the owner wants | Medium | Workflow requirement unmet | Phase zero before anything else; documented fallbacks |
| Plus limits slow the work | Medium | Calendar slip | Luna for routine work; two workers at most; pause, do not buy credits |
| Pixel fidelity limited by a substitute font or dynamic ad sizes | Medium | Visible differences | Metric-matched substitute; measure several ad formats; record differences |
| Machine translation of whole articles into Czech reads poorly | Medium | Unpleasant reading | T-404 compares models on 30 whole articles before fixing one; stronger model for translation if the cap allows |
| Stressful story slips through | Medium | Breaks the core promise | Default deny, hard-negative set, second pass on full text, escalation, a withdraw control |
| Joke supply: few short, clean jokes | Medium | Small pool, repeats | T-104 counts early; several sources; a smaller pool is acceptable |
| Reddit restricts automated access to the subreddit feed | Medium | Main link source unavailable | T-102 tests it; official API with the owner's app registration; other link sources and direct publisher feeds as backup |
| A publisher or joke site objects | Low while gated and for a handful of readers | Source removed | Source switch removes its content within one cycle (Section 3.2) |
| Reference site changes its design mid-project | Low–medium | Rework | Freeze the audit date; our own baselines take over after G2 |
| Runtime cost drift | Low | Over budget | Hard cap, daily budget, usage on the status page |

## 12. Definition of done (first iteration)

The seven-day observation below is T-505 after production activation. D-013 closed the earlier T-103 source sampler. The original hosting and password requirements are superseded by D-001 and D-036. D-037 and D-044 cover the demonstration deployment. [Current decisions](DECISIONS.md)

1. Phase zero passed and recorded, or a fallback approved by the owner.
2. On the owner's phone the feed, article page and joke cards pass the visual suite and the owner's own judgement at G2.
3. The production mobile reader is live over HTTPS on the existing Hetzner host. Pages and images open without a visitor password and retain robots exclusion and `noindex` on every response.
4. For seven consecutive days: the worker ran on schedule; new stories appeared through the day; every published story had passed screening and had a relevant image.
5. Every foreign article opened in Czech as a whole article, switched to the genuine original and back without a network call, and showed the translation notice, the publisher and a source link.
6. No image repeated within any 40 consecutive cards; no joke repeated on a page; every joke fit its slot.
7. Zero stories withdrawn for being stressful during the soak, or each such case added to the golden set and thresholds re-tuned.
8. Runtime spend stays within the approved cap, with hosting costs within approved limits. A restore from the selected encrypted off-host destination succeeds. Operator status accurately reports jobs and failures.
9. Ledger complete: every task `done` or `skipped` with a reason; every deviation from this plan and every model fallback recorded.
10. No secrets and no reference assets in the repository.

## 13. What this plan could not verify

- Where exactly subagent threads appear in the owner's Codex app over SSH, and how they are titled.
- Whether `gpt-6.2-astra` is offered on Plus, and the per-model limits beyond the summarised ranges.
- Whether project-level `.codex/config.toml` is honoured in the installed version.
- Vercel's current free-plan limits (scheduled jobs, function duration, file storage, address protection) and the free limits of the database service. All Vercel statements in Section 4.1 are [K].
- Structured-output support and Czech translation quality of the runtime models.
- Which sources serve whole articles without a paywall and extract cleanly.
- Everything about the existing machine and the tunnel, by design.
- All figures marked [K] and all cost estimates, which rest on stated assumptions rather than measurement.

## 14. Later, outside this plan

A custom domain, opening the site to the public (which brings the rights questions back), search, and consolidating everything on the Hetzner server.

## 15. Owner amendments and deferred backlog — 2026-11-28

This section records later owner instructions and supersedes conflicting requirements above. Task completion, validation evidence, active workers and remaining blockers are tracked in [LEDGER.md](LEDGER.md); this plan holds the requirements and deferred scope. Backlog items below are recorded for later, not instructions to change the current UI immediately.

### Accepted scope changes

- **No password:** the owner removed the passphrase requirement. The password page and gate have been removed and independently reviewed. Keep robots exclusion and noindex; do not restore login from the original requirements or definition of done.
- **Mobile first, desktop deferred:** concentrate on mobile. Do not start desktop implementation or desktop-specific validation without separate explicit owner permission. T-207 is deferred; later dependency chains must not automatically start it. Mobile integration may proceed after accepted mobile UI work and backend prerequisites.
- **No empty ad replacements:** empty Dobrovinky/house rectangles, their reserved dimensions and gaps were removed. Do not restore blank ad-sized placeholders. Actual populated joke cards remain planned; missing joke content leaves no empty reservation.
- **Card previews:** news cards now show their article preview/perex below the headline, including matching Czech copy for paired article fixtures. This feedback change passed scoped independent review; broader T-202 acceptance is still separate.

### Deferred mobile UI backlog

| ID | Item | Later acceptance | Status |
|---|---|---|---|
| UI-B01 | Adjust the wordmark to `Dobrovinky.cz`. | All letters and `.cz` black except the `in` letters highlighted red, following the owner's described Novinky color treatment. Retain the established Dobrovinky project name; the spoken “Dubrovnik” is treated as a transcription variant, not a rename. This is display text, not a domain purchase or hosting change. | Superseded by D-060 and T-208 |
| UI-B02 | Add two links/buttons at the mobile header's top right. | Match the saved reference's visual placement and two color treatments using independent markup. Exact labels and meaningful destinations are to be settled when implementing; no fake account actions or claim of working language switching. | Deferred; not implemented |
| UI-B03 | Remove the header slogan. | Remove “Dobré zprávy, lepší den.” without replacing it with another invented tagline. | Approved under D-060 and included in T-208 |
| UI-B04 | Add double-chevron treatment to category subheadings. | Category/section subheadings have the reference-like two-chevron visual affordance, with an accessible real category link where navigation is offered. Draw independently; do not copy reference assets. | Deferred; not implemented |
| UI-B05 | Whole-site language selection: Czech, Russian and English. | A later language selector changes the whole site's interface and displayed content to the selected language. This is separate from the existing per-article Czech/original switch. Resolve three-language controls and content availability in that future phase; UI-B02 does not implement this feature. | Future feature; not implemented |

These requests do not authorize desktop work. Additional owner UI feedback can be added here before implementation.

### T-208 Mobile homepage and header cleanup

Under [D-060](DECISIONS.md), remove the gray homepage label and its space. Preserve the accessible heading and the sample-content notice in demo fixtures. Remove the mobile header slogan and render `Dobrovinky` in red with black `in`. Verify the header and homepage at the five supported mobile widths.

### T-209 Mobile homepage preview

Under [D-061](DECISIONS.md), render the existing wordmark in black with red `in`. Display the Czech preview on the lead card and show headline and photo on the remaining homepage cards, including subsequent pages. Category cards and article details keep their previews. Preserve photo credits and accessible descriptions for illustrative images. The owner approved the 390 px mobile captures and authorized production rollout on December 6.

### G2 owner approval — 2026-11-29

The owner approved the current mobile prototype through the G2 phone-review question. Completion evidence and remaining implementation are tracked in LEDGER.md. The deferred mobile header backlog above remains scheduled for later; desktop still requires separate explicit permission. This approval does not authorize G3 API spending or G4 deployment.

### Hub context handoff — 2026-11-29

The owner approved a fresh hub chat at the next independently accepted task checkpoint. Finish the current task review, commit a concise HANDOFF.md, then create a fresh chat in the same saved project and canonical checkout. The new hub continues the authorized plan from repository records; preserve active-work and shared-index ownership during the transition. Existing product decisions and G3/G4 gates remain unchanged. Context percentage is a checkpoint reminder rather than a documented model reliability cutoff.


### Reddit discovery clarification — 2026-11-30

Under O6, browser viewing of r/UpliftingNews and following its outbound publisher links is an accepted research route, including retrospective discovery by post date. Keep discovery provenance and the original article date and publisher. The historical RSS access finding remains specific to RSS. The current decision covers browser research; unattended production acquisition remains unverified. [Decision D-012](DECISIONS.md) · [Browser evidence](docs/research/sources.md#browser-discovery-verified-2026-11-30)

### Owner amendments · 2026-11-30

D-013 closes T-103 at the owner's request. The retrospective supplies enough candidate volume to begin editorial calibration. Keep the interrupted time series as observed. The previous seven-day sampling and restart instructions are historical. T-505 deployment soak is a separate future task.

D-014 adds a local story-rating page to T-401. The owner can read a story, rate its fit from 0 to 5, explain the choice and revise it. Carry those examples and learned associations into T-402. The editorial verdict, exclusion checks and original interest scale retain their separate meanings. A completed calibration set and its evaluation still need genuine judgments.

D-015 extends T-405 sourcing to existing Chuck Norris material, including a foreign original with a faithful Czech translation. Record source identity, original wording, translation and fit separately. Feed eligible foreign items to the translation stage alongside other content once connected. Prioritize the story review tool. The collected joke examples remain in the local review queue.

D-016 changes the T-401 review interaction to one continuous feed. Put an optional reason and a single row of six score buttons beneath each story, with immediate in-place saving. Preserve the owner’s saved ratings and current reading position.

D-017 requests full originals for the seven Reddit-sourced calibration examples. Display headline, short intro, complete story and local score controls in that order. A score given to an earlier brief stays with its original snapshot.

D-018 confirms the server workflow for T-302 and T-402. The scheduled worker discovers new candidates and automatically retrieves full originals for supported publishers after summary screening. One-off calibration imports are optional. Verify the deployed timer, screening handoff and approved source routes together at G4.

D-019 brings forward the integration of T-302, T-402, T-403 and a focused T-501 public-reader test. Demonstrate that a Reddit-discovered article can pass the actual worker and render on the news site with its original and Czech paragraphs. Prove rejected and incomplete stories stay unpublished. Preserve the separate G3 account check, source permissions and G4 deployment decision.

D-020 (2026-11-30) expands T-302 beyond the five feed pilots. Discover new publisher domains automatically, screen each eligible link and test a previously unconfigured publisher through the normal mobile publication path. Track discovery coverage separately from complete extraction and publication.

D-021 (2026-12-01) allows a single local live editorial evaluation of the selected real direct-feed item once its dedicated OpenAI key is configured. The private owner preview may show the complete original for rating while the evaluation is pending. General paid scheduling and deployment retain their existing gates.

D-022 (2026-12-01) updates T-402 and T-403. When a listing is inconclusive, retrieve the full story for the admission decision. An accepted story receives a Czech headline and perex. Condense longer bodies using measured Novinky news lengths, with a factual accuracy check against the complete original. Use the same rule for the snow-leopard rerun and preserve the original review and its ratings.

D-023 (2026-12-01) adopts HANDOFF.md as the single current project overview. The fresh hub uses Sol and assigns bounded tickets to Terra or Sol. Earlier architect assignments use the Sol fallback by default. Reserve Astra for rare, focused feedback or independent review. The handoff records the current routing and next ticket.

### Proposed Hetzner browser test for Reddit discovery — 2026-12-03

Add a one-off T-302 test to find out whether the Dobrovinky worker can load the public `r/UpliftingNews/new` listing from the Hetzner host. The last [host inventory](../knowledge-base/infrastructure/hetzner.md#verified-server-state) recorded Ubuntu 22.04.5 LTS on x86-64. Verify the host and Chrome availability when the test runs. If Chrome is needed, use an isolated test environment so the existing services are unaffected.

1. Start Chrome headless from the isolated worker test. Check startup and rendering against a small local feed fixture with a title and an external publisher link. The browser test skips the worker’s `robots.txt` preflight.
2. For the live navigation check, open the public listing once and record the browser mode and whether the page renders post cards, returns a denial or challenge, or fails locally. If headless Chrome fails to start or render for a local reason, retry with regular Chrome in an isolated graphical session. Treat a Reddit denial or challenge as the result and end the test there.
3. Keep the live check to navigation and rendering. Test extraction of titles and outbound links on a local fixture, and exercise queue admission with disposable data. Keep recurring discovery and live automated collection subject to the applicable Reddit permission and project gates. Record which steps ran and whether the result supports a follow-up.

Result on December 3 at 21:20 UTC. The offline fixture passed and Reddit returned HTTP 403 to the single headless Chrome navigation from Hetzner. The test stopped at the denial. [Verification and limits](docs/tasks/T-302-reddit-acquisition.md#one-off-hetzner-browser-test-2026-12-03)

At the owner’s request, a separate graphical Chrome navigation ran on December 4 at 13:44 UTC. Chrome rendered a block page with HTTP 403 and zero posts. This leaves the cause of the denial and unattended Reddit access unverified. [Graphical Chrome result](docs/tasks/T-302-reddit-acquisition.md#graphical-chrome-on-hetzner-2026-12-04)

### Pilot opening stock and operator activity · 2026-12-04

D-028 adds the opening stock to T-501 and T-505. Prepare real candidates from roughly the previous two weeks and run the ordinary checks before opening the pilot. Preserve the publisher's original timestamp and start scheduled intake for new arrivals once approved. T-502 supplies one private timeline of stored operational receipts, decisions and model spend. Confirm that the pilot can display a dated older article and continue adding approved stories. [Pilot and activity runbook](ops/ingestion/README.md#opening-pilot)

### Bounded private trials · 2026-12-05

D-032 lets the hub authorize a private one-time model run with a worst-case bound below $0.50. Apply the existing daily and monthly caps and record the particular run, its bound and outcome. Broader T-404 evaluation, recurring processing and G4 activation retain their respective gates. Preserve the editorial holds and version-specific approvals.

### Calibration provenance · 2026-12-05

D-034 extends T-401 to verified full stories and saved publisher captures beyond T-103. Bind each judgment to its source, keep owner ratings separate, and group duplicate or translated versions before freezing the held-out split. The numerical targets still apply. The sampler stays stopped.

### G4 preview scope · 2026-12-05

D-035 approves a hosted preview on the generated Vercel URL with disposable test data, after the hub verifies free-tier headroom on the existing accounts. Use the preview to verify database grants, media and rollback. Paid setup, production release, domain purchase and the Hetzner service require separate approval. See the [G4 readiness packet](docs/tasks/T-504-g4-readiness.md).

### Single-host target · 2026-12-05

D-036 replaces the Vercel, Turso and R2 target for T-504 and T-505 with the existing Hetzner host. Prepare an isolated Next.js reader and worker, SQLite and local media, a narrow Nginx HTTPS route and independently retained backups. D-035 applied to the earlier Vercel preview and leaves Hetzner setup pending. [ADR](docs/adr/0004-single-hetzner-host.md) · [Preflight](docs/tasks/T-504-hetzner-readiness.md)

D-037 authorizes the disposable Hetzner preview after local verification. Add only its loopback reader and scoped HTTPS route, with synthetic content and rollback. Existing services and production processing retain their separate approvals.

D-038 and D-039 specify the production file boundary and startup order. The public web process reads fixed publication data from the private Unix socket broker. A supervised read-only SQLite connection under the private data owner keeps WAL state available between separate writer runs. Stop and drain the reader connection services before replacing the SQLite file, and verify the restored incarnation before admitting traffic. The synthetic D-037 preview uses its separate fixture. [Broker ADR](docs/adr/0005-local-publication-read-broker.md)

D-040 confines production local image delivery to exact renditions recorded at publication. The broker verifies each requested retained object against that authority and reads it from private storage. A known published image can remain available while retained after story withdrawal. The configured HTTPS media path stays under the Dobrovinky prefix. [Media ADR](docs/adr/0006-local-publication-media.md)

D-041 defers the off-host destination until backup size is measured. T-502 uses the exact encrypted synthetic generation, a read-only pilot inventory and the retention projection to inform that choice. Verify destination headroom and an authorized recovery before production operation. [Backup sizing](docs/tasks/T-502-off-host-recovery-options.md#backup-size-measurement--2026-12-05)

D-043 replaces the earlier retention target with two verified full encrypted backups off-host, including stored images. Stage one backup at a time on Hetzner. Plan for a replacement upload to overlap the two retained copies until verified. [Retention and sizing](docs/tasks/T-502-off-host-recovery-options.md#retention-and-capacity--2026-12-05)

D-044 approves the independently checked Tatras discovery story as the real lead on the disposable T-504 demo, with the other samples clearly labelled as fiction. Use the existing D-037 route, reader and fixture rollback. Production activation has its own approval. [Demo preflight](docs/tasks/T-504-hetzner-readiness.md)

D-045 replaces the fictional demo content with a real-only opening edition from verified past stories. T-506 checks images, Czech editions, model generation and costs before the owner decides whether to enable the daily publication cycle and begin T-505. [Real-story launch plan](docs/superpowers/plans/2026-12-05-t506-real-story-launch.md)

D-049 defines the opening release as an owner-reviewed edition assembled from already collected stories that clear the normal editorial, Czech factual and image checks. The daily intake, editing and publication cycle follows opening approval and production checks. [Go-live checklist](docs/superpowers/plans/2026-12-05-t506-real-story-launch.md#go-live-checklist)
