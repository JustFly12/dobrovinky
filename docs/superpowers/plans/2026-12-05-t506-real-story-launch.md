# T-506 Real-story launch

The owner asked to open Dobrovinky to a broader audience with real stories from past sources and use the opening edition to exercise images, model generation, Czech editions and cost. The owner will review that milestone before authorizing recurring daily publishing. [Decision D-045](../../../DECISIONS.md) · [Current requirements](../../../SPEC.md)

## 1. Replace the mixed public demo with real content

- [x] Keep the owner-approved Tatras story at its current URL and remove the 14 fictional articles and their assets from the public fixture. Verified exactly one real projection, the five credited photo renditions, all five mobile widths, and former fictional URLs returning 404. The previous fixture is retained privately. [Public verification](../../tasks/T-504-hetzner-readiness.md#d-045-real-only-reader--2026-12-05)
- [x] Audit the 76-item saved opening queue. Choose Hera, Vokabulář and Portland for the first review. The normal extractor recovered complete archived articles with 21, 6 and 23 body paragraphs respectively.
- [x] Prepare and independently check the Czech texts, credited images and original source dates. Publish the manually cleared Hera and Vokabulář stories alongside the already approved Tatras story in the isolated public reader. Check all 15 WebPs, the three category routes and the former fictional URLs. [Public verification](../../tasks/T-504-hetzner-readiness.md#d-045-three-story-opening-edition--2026-12-05)
- [ ] Keep the Portland text and full English original in private review until the original-language reuse and standard release checks are settled. Keep publisher date and Dobrovinky release date distinct for any additional stories.

## 2. Prove the editorial path and present the opening edition

- [x] Dry-run the production request path with the exact saved Czech Sciencemag article about nuclear magnetism and its credited image. Verify exclusive use, model availability, current rates and the locally reconciled reservations, and retain the prior unknown charge. The user confirmed 10 cents billed in December and zero on December 5 UTC before the trial. Use a `$0.31` one-run limit inside `$0.32` for the UTC day and `$10` for the month.
- [x] Run that exact historical story through full screening, five-crop image verification, Czech drafting, factual checking and one revision under Luna. The full article and image passed. The revised Czech edition stayed held because a central reference to radio waves was lost. All six responses settled. The published token rates give a receipt-based estimate of `$0.005563`. The guard recorded `$0.009352` at conservative rates, with zero new reservations or unknown charges and zero public rows.
- [x] Exercise the Czech-to-genuine-English switch in the private mobile review using the Portland archive. The private test passed at all five mobile widths, and changing language used no network request. This copy contains the private source capture and stays off the public server.
- [ ] Obtain a clean live foreign-to-Czech result with the exact source, credited media and factual checks. Use the independent audit of the Luna hold as evidence. Keep unapproved drafts and results private.
- [ ] Present the exact real-only opening feed to the owner, with source and image evidence, observed model cost, open holds and editorial approval status. Check the live reader at the five supported mobile widths, source attribution and media, and release/withdrawal behavior on an isolated database. Record the owner's verdict before activating recurring work.

## 3. Activate the daily pipeline after approval

- [ ] Verify approved recurring model access and budget, off-host encrypted restore, and the Hetzner service and alerting setup. Confirm the activation scope with the owner as part of milestone approval.
- [ ] Begin a daily cycle with the direct publisher feeds. On each pass, deduplicate items, get complete publisher text where needed, check fit, prepare and verify the Czech edition and image, and publish passing stories. Retain the source timestamp and hold incomplete or failed items. Add Reddit once unattended access is verified.
- [ ] Run the first-iteration seven-day production check. Track successful jobs, new releases, holds, factual and image quality, model cost, alerts and a tested rollback. [Definition of done](../../../Dobrovinky_implementation_plan_v2.md#12-definition-of-done-first-iteration)
