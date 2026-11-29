# T-202 fixture inputs — 2026-11-28

Prepared for review and integration, not integrated. `fixtures/news/articles.json` contains 43 fictional, explicitly labelled Czech demo entries mapped to 15 existing provisional category IDs. Each points to a distinct local image in `public/demo-images/`; the first 40 can populate articles while three further images are available for separate tiles. The manifest records each actual local size and SHA-256, Commons file page, source image URL, creator, license, license URL, and credit, including the conversion and resize. All text is newly written demo copy, not a real publisher's story. No reference-site imagery or AI-generated imagery was used.

## Acquisition and visual review

- 74 candidate files were fetched from ordinary Commons category/file pages; 43 were selected. Rejected candidates included collages, graphics, unsuitable subjects, close views of the same interior, a panoramic image too short for cards, and small originals. The final images are still illustrations and must not be presented as evidence of real events.
- Public pages and image URLs were checked against each HTTPS host's robots file, DNS was restricted to public addresses, redirects were checked individually, and requests were paced at least 1.1 seconds per host with a 20-second timeout and 8 MiB image limit. The script accepted JPEG, PNG and WebP only; Sharp decoded, oriented and converted the selected files to WebP at quality 78, fitting within 1280 × 1280 without enlarging. No account, API key, paid call, paywall, CAPTCHA or proxy was used.
- One thumbnail request returned HTTP 429; it was not retried. The acquisition script nevertheless continued to the remaining candidates before stopping. Further acquisition should stop or back off on 429 rather than continuing at the ordinary pace. No additional network requests are needed for these fixtures.
- Attribution and licenses were transcribed from the file-description pages' author and license fields, with links retained for verification. The supplied CC license is informational, per owner decision O4; different files can offer alternative terms or contain creator-specific instructions on their pages. A machine-extracted credit is not independent legal review.
- Contact sheets of all candidates and both centered 3:2 and 16:9 crops of the final set were inspected, as were representative full images including the cave, flying bird and historic bridge. Crops retain the recognizable subject in this visual check, but final rendered component placement, focal treatment, and any clipping at other aspect ratios still require UI review. Scratch evidence is in ignored `.local/fixture-assets/` and is not a deployable asset.

## Checks

- `node .local/fixture-assets/verify.cjs`: 43 decoded WebP assets, matching manifest dimensions and SHA-256; 43 unique hashes and no dHash pairs with distance ≤8 among 903 pairs. dHash is only a near-duplicate screening heuristic.
- Manifest/category check against `app/categories.ts`: 43 entries, 15 categories, zero invalid category IDs, missing local images, missing fixture flags or missing demo title labels. `find public/demo-images -type f | wc -l`: 43.
- Combined image size is 9,354,502 bytes; actual widths range 853–1280 px and heights 501–1280 px. Files preserve their full source framing; the card component must set its own stable measured aspect ratio and dimensions to prevent layout shift.

The asset batch does not implement T-202 components or replace the shell acceptance gate. No Next server, build, package change, Git staging, or reference-source report edit was performed. The shared project knowledge summary is outside this worker's assigned write scope; the hub owns final knowledge maintenance.
