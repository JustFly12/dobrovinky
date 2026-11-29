# Environment discovery — T-000

Verified 2026-11-28 (Europe/Prague). Discovery was read-only; bootstrap files were written afterwards.

## Execution environment

- Canonical project: `/Users/evgeniy-mac-home/evg-repoz/dobrovinky`. Initially empty; the owner subsequently supplied `Dobrovinky_project_brief_v6.md`. Both brief and plan have been read. No Git repository exists yet; initialization belongs to T-003 after G0.
- Local execution is macOS/Darwin arm64, not an SSH session. Codex CLI 0.152.1; Node v22.23.3; approximately 252 GiB free disk at inspection. Memory query was denied by the sandbox. Docker binary and launchctl exist; Docker daemon and scheduled-job suitability remain unverified.
- User config exists at `~/.codex/config.toml`; top-level model setting is `gpt-6.1-sol`, effort `medium`. This is a saved setting, not proof of this chat's effective model. No settings were changed. No agent/features section was found by the targeted inspection.
- Subscription/Plus entitlement, remaining quota and the current hub model/effort are not exposed by available metadata. Do not infer them from saved configuration.
- Native delegation tools expose spawn, follow-up, messages and status. Spawn accepts task name, message, model, effort and context inheritance. It has **no custom agent/profile selector**. A task name is not evidence of loading a custom profile. Four total concurrency slots are exposed; the hub will enforce at most two workers.
- Spawn model allowlist: `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6.1-sol`, `gpt-6-astra`. Luna is absent: planned routine fallback is Terra low. Allowlisting does not prove Plus entitlement or a successful invocation.
- Effective worker models, thread names/IDs, follow-up behavior and UI visibility have not been tested. No workers have been spawned. Owner confirmation is required at G0.

## Section 4.1 assumption register

| Assumption | Finding |
|---|---|
| Vercel free Next.js HTTPS hosting | Unknown; verify T-106 against current provider terms |
| Vercel has no persistent application disk | Unknown at execution time; verify T-106 |
| Hobby cron cadence is insufficient for 15-minute ingestion | Unknown; verify T-106 |
| Function duration unsuitable for long ingestion | Unknown; verify exact limits T-106 |
| Built-in production password protection limited | Unknown; application gate remains the agreed default |
| Hosted libSQL and object store fit free limits | Unknown; size and verify T-106 |
| Existing worker host can run outbound scheduled jobs | Plausible from prior runbook; not freshly verified |
| GitHub Actions fallback cadence/minute allowance | Unknown; no fallback selected |

## Section 8 assumption register

| Assumption | Finding |
|---|---|
| Native spawn and follow-up tools exist | Confirmed from this session's tool schema |
| Six standalone project TOML profiles supported by current docs | Confirmed by official documentation; runtime registration unknown |
| This session can select profiles by name | Wrong for the exposed spawn interface |
| Luna can be selected | Wrong for this session's allowlist; use declared Terra fallback |
| Terra/Sol/Astra can be requested | Confirmed allowlist; entitlement/effective execution unknown |
| Custom profile sandbox/provider/MCP override unsupported | Confirmed by official documentation |
| Project concurrency key is documented | Confirmed; runtime loading not observed |
| Exact sidebar placement, titles, effective worker settings | Unknown; owner observation and smoke test needed |
| Recursive worker spawning prevented | Worker instruction only; not a tool-level prohibition |
| Plus quotas/cost estimates in plan | Unknown; no account entitlement or quota API available |
| App-server threads appear in this desktop | Unknown; not tested or used |

## Existing infrastructure context

The shared Hetzner runbook reports a prior 2026-11-28 SSH inspection: Ubuntu 22.04.5 x86_64, approximately 3.7 GiB RAM, 28 GiB free, Docker/Compose available, and an existing unrelated bot. These are saved findings, not a live check in this chat. They suggest an outbound-only container worker is feasible. Scheduler, current capacity, outbound provider access and tunnel topology remain unknown. No SSH connection or infrastructure change was made. Do not alter the bot or expose ports. Final worker selection belongs to T-106/G4.

## Phase-zero blocker and proposed fallback

T-001 can prepare and parse profiles but cannot demonstrate named-profile registration/selection through this chat's tools. T-002 therefore has not started, and G0 has not passed.

Smallest proposed fallback (requires owner approval under brief 8.2–8.3): load each profile's instructions explicitly in the hub, spawn a native worker with its exact allowlisted model and effort, and identify it by a task-based name. This is explicit model routing, **not** named-profile invocation. For the smoke test: routine Terra low and visual Terra high, both read-only, then follow up with a returned worker. Record requested settings separately from effective metadata, and ask the owner to confirm actual visibility. Do not use user-owned chats or a custom orchestration service as a silent substitute.

## Sources and verification limits

- [Official subagent documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents.md), read 2026-11-28: project TOML format, settings, inherited permissions and app activity inspection. Documentation describes general support; it does not add a profile selector to this session's tool schema.
- [Configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference), opened 2026-11-28; exact provider/account limits are deferred.
- Shared infrastructure runbook: `../../knowledge-base/infrastructure/hetzner.md` (prior evidence).
- T-000 discovery did not use API credentials or paid inference. No deployment, account creation, background job or model session was started.

## Phase-zero update — 2026-11-28

The owner approved explicit routing. T-001 is accepted under that deviation; two workers and a follow-up completed successfully. Effective settings remain unobservable. The owner sees workers in chat only, not the sidebar. G0 awaits openability and acceptance of that placement. See `phase-zero.md` for identifiers and evidence; earlier discovery statements above describe the pre-test state.

## Native profile selector update — verified 2026-11-29

The current collaboration tool now exposes `agent_type` with the six project profile names. T-303 was dispatched with `agent_type: dv_builder`; the tool accepted the request and returned `/root/t303_images`. Its declared settings are Sol medium; effective runtime model/effort remain unobservable. Earlier explicit-routing evidence records the previous tool limitation. Resume existing workers to preserve fix context; prefer named project profiles for new tasks while the selector is available. Existing owner approval of in-chat worker visibility remains valid. No configuration or subscription change was made by the agent.
