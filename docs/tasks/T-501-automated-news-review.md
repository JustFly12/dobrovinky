# T-501 independent automated news review

Reviewed locally on 2026-11-30. The review covered Reddit discovery `dd16143`, screening and Czech fidelity `a1763de`/`df9bbdd`, the end-to-end fixture `6c3f71c`, the image recovery regression `b22d742`, and the scheduled-worker integration `a5716fa` with schema 10.

The offline happy path produces one public article from a synthetic Reddit listing and a complete publisher response. It rejects the control before publisher extraction. Production-mode loopback requests rendered the Czech headline on the feed and both full versions with the publisher link on the article route. The OAuth tests verify that mock credentials stay on the fixed token/listing requests, redirects fail closed, and denied, throttled or malformed listings preserve existing data. [End-to-end fixture](../../tests/editorial/news-e2e.test.ts) · [OAuth tests](../../tests/ingestion/reddit-cycle.test.ts)

| Independent probe | Corrected result |
|---|---|
| At 23:59:40 UTC, advance time by 21 seconds just after a durable November model reservation. | Zero fake sends. The reserved liability remains conservatively encumbered. |
| Advance the clock by 180,001 ms after reservation under the production 180-second lease, within one UTC day. | Post-journal authority check refuses dispatch. The stale fence cannot settle the reservation. |
| Restart the writer on the next UTC month after a valid confirmed response, then reissue the exact payload and an altered payload under the same logical attempt. | Exact replay returns the persisted output and usage ID. The altered payload is refused. One total fake send. |
| Pause the first Czech translation attempt for budget after the image commits. Configure later publisher image requests to return 503 and retain valid quota for the next release slot. | The next slot resumes using the durable image selection. One image GET and one eventual public article. |

The initial review reproduced extra dispatch after UTC rollover and lease expiry, and loss of a usable image after a translation pause. Independent reruns closed all three cases. [Dispatch and replay](../../worker/editorial/model.ts) · [Transactional image selection](../../lib/db/writer.ts) · [News orchestration](../../worker/editorial/cycle.ts)

The saved November 23–29 Reddit sample contained 113 posts and 111 distinct outbound URLs. Applying the runtime route filter admitted one MIT URL. Its original dates to December 2025. This establishes narrow route coverage and leaves a fresh Reddit supply unproven. Approved OAuth access and deletion reconciliation, actual model quality and billing, broader publisher coverage, and hosted DB, media and scheduler behavior remain open. [Reddit routes and activation](T-302-reddit-acquisition.md) · [Publisher dispatch policy](../../lib/ingestion/sources.ts)

The scoped offline integration is accepted. Plan T-501’s representative recorded-day visual and integrated failure matrix remain open. Verification included 300 unit tests with the production-mode HTTP fixture enabled, typecheck, lint, four repository security checks, Compose configuration parsing, and the independent SQLite fault probes above. Automatic approval review declined a separate direct CLI smoke test because it uses production transports. The mocked worker and HTTP fixture provided the offline runtime evidence. No provider calls, hosted activation or deployment occurred. [Plan acceptance](../../Dobrovinky_implementation_plan_v2.md#phase-5--integration-operations-and-deployment)
