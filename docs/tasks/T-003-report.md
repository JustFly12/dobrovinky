# T-003 — repository scaffold report

Verified 2026-11-28. The existing project directory now has an initialized, uncommitted Git repository on `codex/bootstrap`. The brief, plan, and existing ledger were preserved. Added a Next.js App Router / TypeScript application, Czech placeholder using CSS Modules, a separate placeholder Node worker, ESLint, Vitest, Playwright, project rules, and ignore patterns. No product features, deployment, credentials, or infrastructure were added.

## Scripts

| Command | Exact script |
| --- | --- |
| `npm run dev` | `next dev` |
| `npm run build` | `next build` |
| `npm start` | `next start` |
| `npm run worker` | `node worker/index.mjs` |
| `npm run lint` | `eslint .` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `vitest run` |
| `npm run test:visual` | `playwright test --grep @visual` |
| `npm run test:e2e` | `playwright test --grep-invert @visual` |

Install from lockfile with `npm ci`; use Node 22.23.3 (verified here). Install browser binaries with `npx playwright install chromium`. The visual script selects future `@visual` tests; no visual audit or baseline is included in this scaffold, so it has no matching tests yet.

## Verification

- `npm run lint`: passed.
- `npm run typecheck`: passed.
- `npm test`: passed, 1 test. Removing the worker entry temporarily caused the test to fail; it passed after restoration. The original first test run could not run because Vitest was not installed yet, so this is a post-implementation failure check, not a strict test-first cycle.
- `npm run build`: passed; `/` statically prerendered.
- `npm run test:e2e`: initial sandbox run could not bind a listening port; an escalated run started the server but found no matching Playwright browser. Browser installation and final result are recorded below.
- npm reported zero vulnerabilities on installation; it also warned installed ESLint 9 is no longer supported. Dependency compatibility and upgrades should be revisited in future work.

## Sources and limitations

The [Next.js installation guide](https://nextjs.org/docs/app/getting-started/installation) documents Node requirements, App Router setup, and ESLint CLI; the [Next.js ESLint guide](https://nextjs.org/docs/pages/api-reference/config/eslint) documents its flat configuration. The [Playwright installation guide](https://playwright.dev/docs/intro) documents installation and browser requirements. Versions resolved from the npm registry are recorded in `package-lock.json`. No clean-checkout install was performed. The shared knowledge-base summary is outside the writable project scope and remains for the hub to update.
- After `npx playwright install chromium`, the escalated `npm run test:e2e` passed: 1 browser test rendered the Czech heading and placeholder text. Next.js warned that the development-only HMR request from `127.0.0.1` was blocked; the page assertions passed. Playwright shut down its managed server.
