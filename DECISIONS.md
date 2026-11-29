# Decision index

Current requirements are in [SPEC.md](SPEC.md). Execution status and commit evidence are in [LEDGER.md](LEDGER.md). The original [brief](Dobrovinky_project_brief_v6.md) and [plan](Dobrovinky_implementation_plan_v2.md) remain the baseline; later owner decisions below take precedence.

| ID | Date | Decision and status | Detail |
|---|---|---|---|
| D-001 | 2026-11-28 | Accepted: no visitor password. The former gate is retired; anonymous pages and images retain robots exclusion/noindex. Administrative writes remain trusted operator actions. | [Access](docs/access.md), [access ADR](docs/adr/0002-withdrawal-and-reader-access.md) |
| D-002 | 2026-11-28 | Accepted: remove empty ad/house rectangles, their reserved dimensions and gaps. Populated joke cards size naturally; absent content leaves no box. | [Owner amendments](Dobrovinky_implementation_plan_v2.md#15-owner-amendments-and-deferred-backlog--2026-11-28) |
| D-003 | 2026-11-28 | Accepted: news cards show an article preview beneath the headline, matching the Czech article version. | [Feedback review](docs/tasks/T-202-feedback-review.md) |
| D-004 | 2026-11-28 | Accepted: mobile only for now. Desktop work requires separate explicit owner permission. | [Owner amendments](Dobrovinky_implementation_plan_v2.md#15-owner-amendments-and-deferred-backlog--2026-11-28) |
| D-005 | 2026-11-28 | Deferred: black `Dobrovinky.cz` wordmark with red `in`, two colored top-right links, slogan removal, double category chevrons; future whole-site Czech/Russian/English switching. | [UI-B01–05 backlog](Dobrovinky_implementation_plan_v2.md#deferred-mobile-ui-backlog) |
| D-006 | 2026-11-29 | Approved: G2 current mobile prototype. The deferred header changes, desktop, API spending and deployment remain separate. | [G2 approval](Dobrovinky_implementation_plan_v2.md#g2-owner-approval--2026-11-29) |
| D-007 | 2026-11-29 | Accepted design: Vercel reader, hosted libSQL, R2 with bounded read-only delivery, outbound worker and operator CLI. Actual accounts, permissions, capacity and deployment require G4 checks. | [Hosting ADR](docs/adr/0001-publication-and-hosting.md), [architecture review](docs/tasks/T-106-rereview.md) |
| D-008 | 2026-11-29 | Accepted: each agent commits a finished task after validation, with separate fix commits and serialized staging in the shared checkout. | [Agent workflow](AGENTS.md#git-and-task-completion--owner-decision-2026-11-29), [repository safeguards](docs/repository-security.md) |
| D-009 | Baseline, retained | Required: runtime API spending has a hard $10/month cap. Live API use waits for G3; provisioning/deployment wait for G4. | [Cost contract](docs/architecture/contracts.md#cost-authorization), [gate ledger](LEDGER.md#gates) |
| D-010 | 2026-11-29 | Repository-local identity: Evgeniy with the verified `JustFly12` account's GitHub noreply address. The initial `codex/bootstrap` branch was renamed locally to `main`; commit hashes and history are unchanged. | [Repository safeguards](docs/repository-security.md) |
| D-011 | 2026-11-29 | Authorized: create a fresh hub chat from the repository handoff at the next independently accepted task checkpoint. Complete the current review first and transfer coordination without overlapping code writers. | [Hub handoff](HANDOFF.md) |
| D-012 | 2026-11-30 | Owner clarification of O6. Browser discovery of r/UpliftingNews links is acceptable. Follow links to their original publishers and apply the existing article and image checks. The recorded RSS failure applies to that acquisition route. | [Browser evidence](docs/research/sources.md#browser-discovery-verified-2026-11-30) |

Add a dated entry when requirements change. Mark superseded entries and link their replacements; do not silently rewrite the history. Architectural decisions belong in `docs/adr/`, with a link here. Proposals, such as the portable research sampler, remain proposals until approved.
