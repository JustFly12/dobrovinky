# T-202 verification fix

2026-11-28: The shell geometry test now retries computed `position: fixed` and `height: 56px` before its first header, menu and wordmark bounding-box reads. The existing geometry expectations and five mobile widths remain unchanged. This addresses the development CSS-readiness race reported in [T-202 review](T-202-review.md); it does not establish first-paint stability.

The `demo-08` image licence URL now uses HTTPS. A parsed comparison to the pre-edit manifest confirmed that this was the only manifest field changed.

Validation: readiness ordering static assertion passed; `npm test` passed 13 tests; `tsc --noEmit --incremental false` and `git diff --check` passed. Against the existing preview with `.local/no-password.config.ts` (`webServer: undefined`), `playwright test e2e/shell.spec.ts --config=.local/no-password.config.ts` passed 12/12; `playwright test e2e/home.spec.ts e2e/feed.spec.ts e2e/shell.spec.ts --config=.local/no-password.config.ts` passed 26/26 using three workers. An initial sandboxed shell attempt failed all 12 at Chromium launch with Mach port permission denied; the successful runs used escalated browser access. The preview was not restarted and no build was run.
