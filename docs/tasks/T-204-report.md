# T-204 deterministic joke-fit validator

Verified 2026-11-28. `lib/joke-fit.ts` exports `validateJokeFit(value: unknown): JokeFitResult` for later backend use. A fit returns `{ fits: true, reason: 'fits', lines }`; rejection returns `{ fits: false, reason }` with a specific typed reason. It reads the fixed rules and glyph table, counts Unicode code points, rejects invalid input, malformed whitespace and unsupported glyphs, and greedily wraps words using calibrated advances including spaces at 304 px. It rejects overlong or overwide words and more than five lines. It neither changes text nor uses a browser, network or model.

All nine typography fixtures and four original source fixtures are covered by unit tests and the mobile browser calibration. The browser test now calls the production validator rather than a duplicate algorithm. Accepted cases were measured in the real card at 360, 375, 390, 412 and 430 px; rejected cases were checked against the rules, not asserted to physically overflow. Five wide-glyph lines measured exactly 110 px at 360 px. With the current table the widest supported glyph is 16.730 px, so 18 such glyphs occupy 301.140 px; the overwide-word branch is defensive and cannot be reached while the 18-character limit and current table remain in force.

## Validation

- Test-first RED: `npx vitest run tests/joke-fit.test.ts` failed because `../lib/joke-fit` did not exist. GREEN: same command passed 29 tests.
- `npm test`: 42 passed across five files; `npm run typecheck`: passed; `npx eslint lib/joke-fit.ts tests/joke-fit.test.ts e2e/joke-card.spec.ts`: passed.
- `npx playwright test --config=.local/no-password.config.ts e2e/joke-card.spec.ts --workers=1`: 11 passed against the existing preview. Initial sandboxed run: 10 browser launches failed because macOS denied Chromium Mach port registration; the non-browser test passed. Repeated outside sandbox successfully.
- No server startup, restart, build, source fetch, deployment, or desktop test. Font or geometry changes require recalibration as recorded in T-203; this evidence does not establish editorial suitability or production supply.
