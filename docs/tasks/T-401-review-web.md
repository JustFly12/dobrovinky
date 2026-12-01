# Local Dobrovinky editorial review

From the Dobrovinky checkout, run `npm run editorial:review` and open
[Editorial Review](http://127.0.0.1:3219/review) on the same computer. Stop the
server with Ctrl-C. The review tool runs separately from the Dobrovinky reader
and uses Node.js 22.23 or later.

The 50 stories form a fixed calibration set. A pasted or saved article can correct
an individual example. Routine server collection follows the scheduled ingestion
worker, which stores complete originals for supported publishers after summary
screening. Owner ratings always identify the version shown in this review tool.

## Review stories

- **Review** opens the full 50-story feed. Scroll to read each story and
  its tags. A publisher introduction, when available, appears directly below
  the headline, followed by source details and the full story. A **Review brief**
  label identifies a brief in the feed or in a rated snapshot. **Read original**
  opens the publisher’s article. **Published** shows the publisher date,
  and **Shared** shows the discovery-post time.
- Publisher credits and links appear with the relevant story. Historical
  ratings made against a live publisher page remain read-only under **Ratings**,
  alongside a link to the publisher.
- Enter an optional reason beneath the story and tap a score from **0 Bad**
  to **5 Amazing**. Wait for **Saved** under the same story. Keep scrolling
  to rate more or leave a story unrated. With JavaScript available, saving
  keeps your scroll position and any reasons you’re drafting on other
  stories. The plain form returns to the rating you just saved.
- Change a rating on the feed or open a story under **Ratings**. Tap the
  same score to save a reason change. Clear the reason and tap a score to
  remove it. **Previous rating** opens the earlier score and reason.
  If a newer score was saved in another tab, the card shows that score
  and keeps your draft. Tap again to confirm your new rating.
- **Taste profile** shows the set of current taste labels, recurring tags with
  evidence and recent notes. When the next story has enough related examples,
  the profile shows a comparison with links to the ratings behind it.

## Local files and recovery

The default corpus is `.local/editorial/stories.json`. Supply a UTF-8 JSON
array with unique stable story IDs. Each item has `id`, `title`, `body` (a
nonempty array of paragraphs), `url` (the original publisher's HTTP(S) URL),
`publisher`, `language` (a language tag) and `tags` (an array of strings).
Optional fields are `intro` (the publisher's introductory text, up to 3,000
characters), `discoveryUrl` (HTTP(S)), `publishedAt` (publisher date),
`discoveredAt` (discovery-post timestamp in ISO format with an explicit
timezone), and `kind` (`article` by default or `brief`). Use briefs only for entries
whose text is actually a brief. Replace the file atomically when working with
a running server. A missing file leaves an empty queue. Malformed files show
an error on Review. Saved ratings and their profile remain readable.

Use `byline` for the writer's name and link the publisher to the original story.
`topCredit` and `endCredit` each take an object with a plain-text `label` and an
HTTP(S) `url`. Use `bodyLinks` for inline source links. Each object takes a
zero-based `paragraph` index, a `start` and exclusive `end` in UTF-16 code units
of the trimmed paragraph, and an HTTP(S) `url`. Ranges may touch and must
otherwise be disjoint.

Include the fixed article text in `body` so it is preserved in each rating
snapshot. A historical hosted rating stays in the revision export with its
original metadata and digest. Effective taste labels use fixed-text ratings.

The separate ratings database defaults to `.local/editorial/ratings.sqlite`.
Do not commit either file or its sidecars. For a file backup, stop all review
processes before copying the database, or use SQLite's online backup API.
Restart with the same database to resume. Overriding a path does not move or
copy existing data. Browse historical snapshots under Ratings even if the
corresponding corpus file or story has been replaced.

Environment variables `DOBROVINKY_EDITORIAL_CORPUS`, `DOBROVINKY_EDITORIAL_DB`
and `DOBROVINKY_EDITORIAL_PORT` override their defaults. Only the port can
change about the address. Use `127.0.0.1` in the browser. Keep the tool local to
the operator's user session. The loopback listener validates Host and requires an
exact same-origin form POST and a per-process token for writes. No endpoint
changes the publication database.

## Offline taste evidence

```sh
npm run --silent editorial:review -- profile
npm run --silent editorial:review -- score /path/to/new-story.json
```

`profile` and **Download profile and rating history** emit schema v1 with the
method version, counts, histogram, detected tag patterns, effective owner
labels and revision history. Each revision identifies the operator role, UTC
time, score, note, superseded revision and source snapshot with its SHA-256
hash. The label refers to a particular normalized snapshot. A materially
revised source, changed provenance, or changed review tags can produce a new
snapshot to review. When a full article replaces a brief, it starts unrated.
The historical brief and its ratings remain available under **Ratings**.
Exports contain the corpus text for rated stories and private notes. Keep
exports under ignored local storage.

The effective labels use the most recent owner rating per stable ID and
publisher URL (URL fragments ignored). Tag patterns require two or more
ratings in the same range and at least two thirds of all the tag's effective
ratings in that range. The ranges are high (4–5) and low (0–1). Examples show
the contributing scores, including ratings outside the range.

The offline `score` command accepts one story object in the corpus format. It
compares distinctive headline words and normalized exact tags against up to
eight independent related ratings. A match requires a shared tag or two shared
headline words. Shared tags carry more weight. The output cites the source,
snapshot hash, owner revision, reason and overlap for each example. With fewer
than three related ratings it returns a status and no numeric estimate. It
excludes the target story's own stable ID or publisher URL from its evidence.

The score is a reproducible similarity-weighted estimate. The tool derives
preferences only from actual operator ratings. The estimate is offline taste
evidence for later screening work and confers no publication approval. It has
no calibration guarantee, understands no cross-language synonymy, and may miss
duplicates with different IDs and URLs. The profile and CLI do not train or call
a model. For code reuse, `buildProfile` and `scoreStory` are exported from
`worker/editorial-review/profile.ts`.

## Validation

Run `npm test -- tests/editorial-review/review.test.ts` and
`node --import tsx tests/editorial-review/mobile.ts` with loopback binds
available. The browser runner uses Chromium and disposable files and never
opens the default ratings database.

## Czech reading editions

The default local review feed checks for the selected story’s completed v2 assessment each time it displays or saves a score. A full editorial pass and a verified Czech edition replace the matching English text on screen. The original source link still works. The reading copy has its own content hash, so a score on the English version stays in the rating history and the Czech edition starts unrated. A held story continues to show its original for private review.
