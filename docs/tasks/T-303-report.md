# T-303 image pipeline

Local implementation and verification, 2026-11-29.

## Results

- The worker reuses the T-302 fetch gateway, including durable origin state and source revision checks on dispatch. Candidate order is credited publisher lead or first content image, locally indexed Commons, then locally indexed stock. The final fetched asset URL is normalized for duplicate comparison. An offline verifier must approve the exact extracted story, provenance, source image and five rendered crops. Missing credit, blocked routes, unsuitable crops, distress, irrelevance and uncertain or unavailable evidence cannot reach publication. The source item is moved to `held` when no candidate qualifies.
- The following WebP dimensions come from mobile display proportions in [T-101](../reference/T-101-report.md), with output resolutions chosen for this implementation. Crops center on the normalized focal point where geometry permits and cannot upscale. Sharp 0.35.5 is now direct. Decode runs in a separate credential-free child process with a single libvips worker, no Sharp cache, 12 MB compressed and 24 MP input bounds, and a 12-second parent timeout. The prepared rasters strip source metadata, honor EXIF orientation, and reject animated inputs. Encoder quality tries 82, then 72 if the role exceeds its cap. HTML and live review services were outside the test.
- Exact source SHA-256, normalized URL and pairwise 64-bit dHash at Hamming ≤8 are used. The writer keeps publisher images story-owned, checks the last 39 visible chronological releases and category/ancestor releases, and counts 30×24 hours of pool uses including withdrawn uses. The feed helper carries 39 previously displayed fingerprints through scoped, featured and paginated sequences. The writer rechecks release-time state transactionally. The helper and scoped public feature lookup are the T-305 handoff. Production feed assembly and cursor wiring are part of T-305.
- The uploader verifies the encoded digest, reserves pessimistic capacity in the fenced database, fsyncs the attempt journal, and repeats the admission check before dispatch. An existing-key receipt requires one separately reserved and journaled bounded GET and a matching digest and size. Ambiguous outcomes preserve liability. Successful partial writes are physically accounted for and may be unreferenced. The five logical assignments and image review commit together under the writer fence, with exact canonical URLs, matching physical bytes and immutable metadata.
- Source page, asset URL, creator when known, non-empty credit, license when known, dimensions, focal point, raw SHA-256 and dHash are stored. A retained review ID/flags carry the evidence-binding and approval digests. The established review schema's numeric text-review fields are unused by the offline image verifier. The public projection includes attribution and the fixed Czech caption on illustrative images.
- The real SQLite test initially failed scheduling a T-302 extraction with figures because release recomputation omitted figures from its digest. The publication owner now passes the persisted figure data through when available. Legacy figure-less inputs keep the original digest shape. Current and older restore tests remained green.
- The read-only handler returns robots exclusion and accepts canonical GET/HEAD paths. Invalid requests, cache hits, robots and disabled origin use zero origin operations. A miss dispatches one matching read and never retries. It checks WebP signature, digest and role size for GET. Origin errors and timeouts return a bounded error. Admission uses explicit account headroom rather than presuming a free allowance.

| Role | Dimensions in pixels | Maximum bytes |
|---|---:|---:|
| Thumb | 192 × 128 | 20,000 |
| Portrait | 192 × 192 | 40,000 |
| Small wide | 480 × 270 | 60,000 |
| Card wide | 768 × 512 | 100,000 |
| Article lead | 864 × 486 | 180,000 |

Aggregate ceiling is 400,000 bytes. The synthetic tests checked every role cap and rendered crop digest.

## Reproduce

- `npm test -- tests/images` passed 18 tests in five files. The cases cover render bounds and focal handling, URL/exact/near identities, category-filtered and featured page windows, real publisher and illustrative stock publication from figure-bound extraction, the 31-day withdrawn stock simulation, stored attribution and no-suitable-image hold, digest-strict conditional writes, ambiguous partial uploads, missing quota/journal and expiry, exclusive local file creation, canonical GET/HEAD, origin errors, and no origin retry.
- `npm test` passed 135 tests in 20 files, including existing legacy migration/restore, ingestion and publication checks. SQLite emitted its standard experimental warning.
- `npm run typecheck` and `git diff --check` passed. `npm run lint` exited 0 with the existing raw-image warning in `app/feed.tsx`.
- `npm run test:security` passed four checks. `npm run security:history` scanned 40 commits with no leaks reported.
- A clean-temp offline `npm ci --dry-run --ignore-scripts --no-audit --no-fund` passed lockfile planning for 542 packages. Full offline installation ended with `ENOTCACHED` for `ws@8.23.1`. `npm ls --package-lock-only sharp` resolved the direct dependency at 0.35.5, matching the native Sharp used by the tests and raster subprocess.

## Boundaries and handoff

See the [local runbook](../images/README.md) for the worker and delivery interfaces, feed window inputs and restart handling. The publisher and fallback fixtures use generated pixels and the accepted network gateway under fake dispatch only. The [T-105 preliminary study](../research/images.md) gives first-day feasibility from 15 stories. The synthetic tests establish mechanics. Real crop coverage, similarity threshold accuracy, accessibility and approval quality across a production pool remain unmeasured. Live provider access, verified account quota, provider-level conditional create/retention, edge limits, deployed hard resource isolation and production verifier operation remain G4 or authorized editorial work. No real image, API or article was acquired for this task.

## First review correction

Verified 2026-11-29 against the six findings in [the independent review](T-303-review.md).

- Public admission validates all four required fields explicitly. An incomplete or malformed observation yields no permit. Both cache operations have bounded deadlines and receive an abort signal. A timed-out lookup returns 503 without calling origin, and a timed-out write returns the completed response from the single origin call.
- Each new object reservation carries the quota observation it used. The post-journal admission check refuses a superseded observation for both writes and collision-verification reads. A revoked reservation remains charged, even when the fake provider confirms no call occurred.
- Approved story-specific alt text lives in the story's digest-bound image review. New and rebuilt public projections use that review's text. Historical reviews without it use the immutable asset alt. Eligible stock reuse retains the original image row and physical files, and a candidate-specific immutable assignment conflict allows the next candidate to be evaluated. The fixture publishes the same asset with a different approved alt at the exact 30-day boundary and reads the original asset record back unchanged.
- The shortlist still returns at most eight indexed candidates. It budgets up to two for qualifying stock matches and evaluates the Commons results first. Verifier output is validated at the runtime boundary. Malformed results cannot approve an image, and candidate exhaustion durably holds the item.

The first regression run of `npm test -- tests/images/pipeline.test.ts tests/images/delivery.test.ts` reproduced six failures on the original implementation. Running `npm test -- tests/images/pipeline.test.ts -t 'revoked quota after a get|incompatible asset metadata'` against the original checkpoint in an isolated scratch copy reproduced both additional failures. With the corrections, `npm test -- tests/images` passed 25 tests and `npm test` passed 142 tests in 20 files. Typecheck, diff checks and four security tests passed. History Gitleaks scanned 42 commits and found no leaks. Lint exited 0 with the existing `app/feed.tsx` warning. The hub independently verified a clean installation of the exact, unchanged lockfile and that native Sharp 0.35.5 can encode WebP. No schema migration was needed.
