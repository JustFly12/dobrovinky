# Mobile visual regression

Run the complete suite against a dedicated SQLite fixture and isolated production-mode loopback server.

```sh
npm run test:visual -- --workers=1
```

Playwright migrates and seeds a new local G2 fixture database through the test launcher before building and starting Next. It freezes the fixture clock and generates a one-run cursor key. The server binds to port 3217 by default. Set `DOBROVINKY_TEST_PORT` to an available port when needed. To use a separately started database-backed fixture preview, set `DOBROVINKY_TEST_URL` to its loopback URL.

The suite tests 360, 375, 390, 412 and 430 CSS px in Chromium. It compares representative retained header, menu, home card, category, article and footer measurements with the T-101 JSON: applicable dimensions and horizontal positions within 1 px, and relevant computed type and colors exactly. Owner-added previews, compact jokes, omitted ads and differing fixture content make absolute document offsets and text-dependent heights unsuitable reference contracts. Georgia is followed by bundled Gelasio in feed/category stacks; article already prioritizes Gelasio. Android device resolution remains untested.

The `t206-mobile` PNGs are Dobrovinky's own macOS Chromium baselines: home, menu, populated category, article, compact story and joke card at each width. The test waits for header CSS, scrolls through and decodes images, returns to the top and waits for fonts. Only the development `nextjs-portal` is hidden with screenshot-local CSS. To update baselines deliberately, use `--update-snapshots`, inspect the changes, then run three verification runs without updates. They establish regression stability, not reference parity.

Two local-only transplant tests skip if their respective ignored `reference-captures/fresh-menu-360.png` or `fresh-home-360.png` is absent. A skip supplies no reference comparison evidence. The menu test temporarily substitutes the same text and gates the whole 336 × 45 crop at 1.5% using a per-channel 30/255 tolerance; its text-masked value is diagnostic only. The lead test extracts the reference photo and headline in memory, serves the photo through a transient route, and substitutes text only in the browser. It checks photo pixels with the same strict rule and reports raw headline difference. For the exact headline crop, it uses Playwright's public anti-alias-aware image matcher at threshold 0.1 and a 1.5% maximum, together with exact CSS and two-line ink-bound assertions and negative controls. It writes the extracted reference crop only to the ignored `t206-reference` snapshot folder each run; the test skips under snapshot-update modes that could overwrite it with actual output. No reference assets enter application or tracked baselines. These comparisons cover sampled primitives, not the whole card or owner-added preview.

The local production probes and their limits are recorded in [the task report](../tasks/T-206-report.md). First-frame appearance, physical phones, other engines and field performance remain unverified. On this host Chromium requires execution outside the sandbox because Mach-port registration is denied inside it.
