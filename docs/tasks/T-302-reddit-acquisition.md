# Unattended Reddit discovery

Verified locally on 2026-11-30. Reddit's public `/r/UpliftingNews/new/` opens for ordinary browsing. A separate live probe with the worker's `DobrovinkyBot` user agent returned `robots-denied` at the gateway before the listing was requested. The retired RSS route remains a separate disabled entry and its stored records retain their original source IDs. [Earlier source evidence](../research/sources.md#browser-discovery-verified-2026-11-30)

The implemented unattended route uses application-only OAuth for an existing confidential Reddit app whose access explicitly covers this use. The normal quarter-hour tick exchanges client credentials at `https://www.reddit.com/api/v1/access_token` and reads one page of up to 100 newest posts from `https://oauth.reddit.com/r/UpliftingNews/new?limit=100&raw_json=1`. The per-process token is reused until one minute before expiry. A fresh short-lived scheduled process can obtain its own token. Credentials travel only to the two exact API endpoints, with Reddit's requested identifying user agent. Both use the shared gateway's DNS checks, TLS, response limits, durable pacing and backoff. The authenticated API policy applies to those fixed endpoints. Public publisher fetches use the anonymous gateway and require robots clearance. D-020 describes the article and image scopes below. Redirects from the API endpoints fail closed. HTTP 403, 429 and malformed responses record a failed poll. There is no unauthenticated fallback. [Reddit's Data API guide](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki) · [Application-only OAuth](https://github.com/reddit-archive/reddit/wiki/OAuth2#application-only-oauth) · [Listing API](https://www.reddit.com/dev/api/#GET_new)

The candidate records the Reddit post ID, permalink, share time and observed score separately from the publisher and canonical article URL. Reposts of the same publisher URL preserve first-observed provenance and the current editorial stage. D-020 expands the first release beyond its five specialized publisher routes. The enabled Reddit source can discover a new publisher directly from a submission. Anonymous fetches are bound to the exact article URL, followed by eligible exact same-origin image candidates. Stored disablement, withdrawal and matching path restrictions are respected. Reddit-internal, pinned and video submissions are filtered. A missing publisher feed does not prevent acquisition. The submitted title can inform summary screening. Complete headline, byline, publication date, body and figure evidence are extracted from the publisher after a stored summary pass. A missing publisher date stays absent. Image verification, reviews, translation where required, and publication retain their existing gates.

## Activation prerequisites

Start with the seeded `redditOAuthSource` disabled. A trusted operator can enable that source at a higher configuration revision after G4 and Reddit approval. Keep the approved `DOBROVINKY_REDDIT_CLIENT_ID`, `DOBROVINKY_REDDIT_CLIENT_SECRET` and `DOBROVINKY_REDDIT_USERNAME` in the trusted worker environment. The username is the app owner's designated Reddit contact for the user-agent header. The legacy `reddit-r-upliftingnews` RSS entry stays disabled. Enable desired pilot publisher records through the existing operator path. Keep the approved Reddit API path configured. New publishers are identified from submitted links. Per-host path restrictions apply when configured, and the operator can disable or withdraw a publisher. The current reader does not consume any Reddit credential. [Worker runbook](../../ops/ingestion/README.md)

Reddit's OAuth guide documents this grant for existing access. Reddit ended new public Data API requests on 2026-10-31 and says the remaining public access ends in March 2027. No approved app access was available or tested here. Confirm the use, retention and deletion obligations for the exact approval before activation. In particular, Reddit requires removal of retained data for deleted posts. The newest-post listing does not report deletions after a post falls outside the page, so activation also needs a deletion reconciliation procedure covering retained provenance and submitted titles. Fixture validation does not establish approval or live availability. [Reddit access changelog](https://support.reddithelp.com/hc/en-us/articles/55472297340308-Changelog-November-10-2026) · [Reddit Data API guide](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki)

## Verification

- The normal ingestion tick discovers an OAuth listing fixture, persists its Reddit metadata once across a repost, and fetches a complete MIT News fixture only after the recorded summary passes. The MIT feed is disabled, and only the appropriate API requests carry credentials. Separate scenarios cover disabled defaults, missing credentials, redirects, 403, durable 429 backoff and an invalid listing.
- Replaying the ignored November 30 MIT capture through the existing extractor produced 21 text blocks, two figures, the original byline and publisher date of 2025-12-03. The publication date predates the Reddit share measured in November 2026. [Capture evidence](T-401-story-examples.md)
- The image and publication fixture verifies that a link-discovered original can reach the public article projection with the publisher's link and image credit while its publisher feed is disabled.

## D-020 cross-publisher replay (2026-11-30)

The November 23–29 sample contains 113 posts, 111 distinct submitted URL strings and 70 hostnames. The old routing code recognized one distinct link. Replaying all destinations through the updated routing function admitted 111 candidate URLs. The single HTTP submission is attempted at the same path over HTTPS. This replay measures discovery coverage only.

Replaying four saved publisher pages through the new production extractor matched all 18 KPBS paragraphs and all 12 LAist paragraphs against the previously checked originals. Both yielded the publisher’s byline and zoned publication date. Three credited same-origin Grist images qualified for the next image check. The 10 Grist story paragraphs matched the editorial body in its separate reprint package, which also includes surrounding credits and notices. The Mongabay page was held because its canonical URL differs from the submitted path. None of these replays contacted a publisher or published its text.

The opt-in production-mode mobile test exercises the ordinary tick with a recorded listing, a newly encountered publisher, a credited image, model responses and local storage. Both complete language versions reached the reader. A separate rejected item stayed unpublished. This establishes local integration and leaves actual hosted throughput unmeasured.

## One-off Hetzner browser test (2026-12-03)

At 21:20:25 UTC, headless Google Chrome for Testing `153.0.8010.12` made one navigation to `https://www.reddit.com/r/UpliftingNews/new/` from the Ubuntu 22.04.5 x86-64 Hetzner host. The request reached Reddit and returned **HTTP 403**. The probe skipped the `robots.txt` preflight and ended at the denial. The owner separately requested a graphical Chrome test on December 4. [Test plan](../../Dobrovinky_implementation_plan_v2.md#proposed-hetzner-browser-test-for-reddit-discovery--2026-12-03)

The probe reused the cached Playwright `v1.63.0-noble` image (`sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27`) with its non-root user and the Chrome sandbox enabled. Startup initially failed at Chrome’s sandbox `chroot` call. Allowing that call in the temporary [Playwright seccomp profile](https://github.com/microsoft/playwright/blob/v1.63.0/utils/docker/seccomp_profile.json) fixed the offline launch while container capabilities stayed dropped. The network-disabled synthetic feed yielded the expected post title, ID and publisher link. The nine `tests/ingestion/reddit-cycle.test.ts` cases passed locally, including candidate admission in disposable SQLite. This was a browser diagnostic, so no live posts were extracted or queued, and no scheduled source was enabled. Verified removal of the temporary host containers and transfer directories. The cached image was already present.

## Graphical Chrome on Hetzner (2026-12-04)

At 13:44:05 UTC, Chrome for Testing `153.0.8010.12` opened the same listing once in a graphical Xvfb session on Hetzner, using a fresh browser profile. The main document returned **HTTP 403**. Chrome rendered “You’ve been blocked” and zero post cards. The user agent had no headless marker and the page reported `navigator.webdriver === false`. Both browser modes received 403 from the same host. The response did not identify the rule responsible for the denial.

The test ran as the image’s non-root user with the Chrome sandbox enabled. The temporary Playwright filter allowed `chroot` in the test container. An SSH tunnel carried browser control. Chrome’s Reddit request went directly from Hetzner. The test stopped at the denial. The browser, container, SSH tunnel and temporary filter were removed. The KinoPub container was still running after cleanup.

## Extract publisher links from a saved page

### Save the open feed with the Chrome extension

1. In `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select [`extensions/dobrovinky-reddit`](../../extensions/dobrovinky-reddit/).
2. Open `https://www.reddit.com/r/UpliftingNews/new/` in your usual Chrome window. Scroll if you want to include more cards. The extension saves the cards currently loaded on the page.
3. Click **Dobrovinky Reddit Capture** in Chrome's Extensions menu or toolbar. Chrome downloads `upliftingnews-<timestamp>.html`. Hover over the icon for details if it shows `!`.

The extension reads the current tab on click in your existing Chrome session. The local HTML file contains the feed cards' destination URLs and works with the same parser and outbox commands below.

Verified on 2026-12-05 in an isolated Chromium profile. The toolbar action downloaded a snapshot from a test feed, and the saved-page parser reproduced the expected publisher links in order. A feed with no cards and a different subreddit's page produced no download.

### Send publisher links directly from Chrome

Reload the unpacked extension, open its **Options**, and save the operator's upload token for the current Chrome session. On the open r/UpliftingNews feed, right-click the toolbar icon and choose **Send links to Dobrovinky**. The badge shows the number of links queued by the receiver. Hover over the icon for the full receipt or error. Once enabled, the worker processes queued batches during its regular run. [Receiver contract and activation](../../ops/ingestion/README.md#authenticated-chrome-upload)

Verified locally on 2026-12-05. Nginx accepted an authenticated HTTPS fixture request over the Unix socket, rejected incorrect methods, missing authentication and malformed JSON, and reported an exact retry without creating another file. The normal worker imported a receiver batch and deduplicated against RSS. The Chromium fixture verified session-token save and clear. The Nginx configuration and systemd units passed local syntax checks.

D-048 activated the receiver on Hetzner on 2026-12-05. A synthetic authenticated HTTPS submission queued one file and its retry reported a duplicate. The test file was removed. Operator token setup and a live submission from the extension remain to be verified. [Live verification and rollback](../../ops/ingestion/README.md#d-048-live-receiver--2026-12-05)

### Capture from the command line

On a Mac with Google Chrome installed, capture the latest listing and extract its publisher links in one command.

```sh
mkdir -p .local
snapshot=".local/upliftingnews-$(date -u +%Y%m%dT%H%M%SZ).html"
node --import tsx scripts/editorial/reddit-links.ts --download "$snapshot" > "${snapshot%.html}.json"
```

The command opens `/r/UpliftingNews/new/` in a fresh Chrome session, waits for feed cards, saves the rendered HTML, and prints the links as JSON. It captures the cards loaded by the initial navigation. If Chrome displays “Prove your humanity”, complete the check in the browser within two minutes. An HTTP error or a timeout leaves the HTML file unwritten. Choose a new filename for each capture. You can combine `--download` with `--outbox .local/reddit-link-intake` to stage new links directly.

On 2026-12-05, Reddit returned HTTP 200 with a human-verification screen and no feed cards in a fresh Chrome session on the Mac. Local browser fixtures verified capture after manual confirmation, parsing, and failure handling. Capture past the live verification screen was not verified.

Run the local parser against a saved r/UpliftingNews listing to write a JSON array in feed order:

```sh
node --import tsx scripts/editorial/reddit-links.ts "/path/to/saved-page.html" > publisher-links.json
```

The parser reads the destination on each feed card and applies the established publisher URL rules. It keeps link-bearing posts in order and preserves their URLs, including repeats across posts. The December 4 snapshot had 27 cards and produced 26 publisher links. The remaining card was a Reddit gallery. The parser reads a local file and writes to standard output.

Use the private outbox to create transfer-ready batches containing only new canonical publisher URLs:

```sh
node --import tsx scripts/editorial/reddit-links.ts --outbox .local/reddit-link-intake "/path/to/saved-page.html"
```

The outbox stores URL history and any batch awaiting a file write in `.reddit-links.sqlite`. It writes each complete JSON array under a name derived from the payload digest. Keep the database when moving batches out of the outbox so later snapshots skip those URLs. Running the command with only `--outbox .local/reddit-link-intake` finishes writing pending batches. On December 4 the saved page staged 26 links on its first run and zero on its second. A concurrent two-process check produced one complete batch.

The uploader source reads an owner-supplied JSON array from a private inbox. The ordinary ingestion tick checks it after polling RSS and adds eligible links to the same article pool. It binds each item to its batch and uses the existing gateway and article extractor to obtain publisher metadata. A local context hold records the absence of a summary. Full-text, image and Czech edition evidence are still required for release. The upload records no Reddit post time or permalink.

Verified locally on December 4. The actual Mac batch admitted all 26 publisher URLs into a disposable queue without contacting their publishers. Replaying the file added zero items. In separate isolated tests, an RSS duplicate was skipped during the same tick, an uploaded page refused by the publisher's robots policy was held, and a synthetic uploaded story reached the reader after its full review, image review and Czech edition checks. The host inbox is configured separately after G4. [Inbox setup](../../ops/ingestion/README.md#uploaded-publisher-link-inbox)
