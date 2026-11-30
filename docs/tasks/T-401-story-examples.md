# Owner story examples

The first queue contains 50 real publisher stories. Seven short briefs link to both the original publisher and the r/UpliftingNews post from the November 23–29, 2026 retrospective. The other 43 entries contain full English or Czech paragraphs from previous local publisher captures. All 43 matched the independent T-302 paragraph comparison. Counts refer to 50 distinct publisher URLs across 11 publishers. The date of a Reddit share can be much later than the original article.

Each entry carries a few descriptive editorial attributes. For example, Jeremiah performing CPR is a personal action with an observed benefit. MIT's glucose-monitor experiment is early research in health and technology. Funding books for families involves collective action, education and access to services. These attributes describe the story. The owner supplies the score and may explain which details mattered. When preparing future examples, reuse the same attributes when the article supports them, including across source languages. Add an attribute when it captures a genuinely different feature. Keep tentative research and demonstrated outcomes distinct.

## Rebuild the queue

Run from the repository root. Choose a new output filename when comparing with an existing queue. The script refuses to overwrite a file. Stop the review server before intentionally replacing its corpus. Preserve its separate SQLite ratings file.

```sh
node --import tsx scripts/editorial/prepare.ts --with-archive .local/editorial/stories.json
```

This uses the existing local research captures, the accepted publisher extractors, the capture SHA-256 values and the reference paragraph hashes. It makes no network requests. The portable seven-brief version can also be prepared without the private captures.

```sh
node --import tsx scripts/editorial/prepare.ts --briefs-only .local/editorial/briefs.json
```

The manifests in `scripts/editorial/` contain original briefs, source references, descriptive attributes and integrity checks. Full publisher texts, personal ratings and notes stay in the ignored local directory. This calibration batch contributes owner evidence to T-401. Its 200-item evaluation set, hard-negative labels and production screening are still pending.
