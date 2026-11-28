# T-002 phase-zero smoke test

Verified 2026-11-28. Owner approved explicit native model/effort routing in place of selecting named profiles. Each worker was instructed to read its prepared profile and obey its scope. No custom profile loading is claimed.

| Worker | Native identifier | Requested model / effort | Effective settings | Result |
|---|---|---|---|---|
| Routine | `/root/t002_routine_smoke` | gpt-6.1-terra / low (Luna fallback) | Requested, not observable | Correct brief headings and paired-language requirements |
| Visual | `/root/t002_visual_smoke` | gpt-6.1-terra / high | Requested, not observable | Correct seven viewport widths and five measurable visual requirements |

The tool returned canonical task paths rather than UUIDs or chat links. Task names were supplied through `task_name`; exact app display titles were not independently exposed. Both workers completed and their results were returned to the hub. Neither was instructed to spawn descendants; no descendants appear in the native inventory.

The hub then used `followup_task` on the existing routine worker. It answered the follow-up correctly: $10/month runtime cap, no unnecessary language switch on Czech originals. No manual session creation was required. Hub verification used document searches for the eight brief headings, O8, Czech-original behavior and target viewport widths (360, 375, 390, 412, 430, 768, 1280).

Owner observation: workers are visible in the chat, **not** beneath the project/session in the left sidebar. This does not satisfy the originally requested sidebar placement. A follow-up asks whether both workers can be opened and whether the native in-chat location is acceptable under the plan's permitted fallback. G0 remains pending until that answer.

No application code, infrastructure changes, deployments, API key use or paid runtime calls occurred. Codex worker runs consume subscription quota. T-001 configuration parses, but runtime enforcement of its concurrency key and named-profile registration remain unobserved; the hub itself limited concurrency to two workers.

Next: if the owner accepts and can open the native workers, record G0 passed with the placement deviation and dispatch T-003. If sidebar chats are required, stop before implementation and assess the plan's documented alternatives; do not silently create user-owned chats or custom orchestration infrastructure.

## Owner verdict — 2026-11-28

Owner confirmed: “Both open, and the in-chat location is acceptable.” G0 passed with accepted in-chat placement and explicit-routing deviations. Effective settings remain requested, not observable.
