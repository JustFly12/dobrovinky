# Owner story examples

The current queue has 50 distinct publisher stories. The first version contained seven Reddit-discovered briefs and 43 complete articles from the T-302 publisher captures. D-017 requests full originals for all seven. Five now have their original headline, an intro and the entire article in the feed. Previously rated brief snapshots stay accessible under Ratings. Dates describe both publication and discovery; the MIT article, for example, was published in 2025 and shared on Reddit in November 2026.

| Source | Current review input |
|---|---|
| MIT News | 21 publisher text blocks with the original headline and subheadline, Anne Trafton's byline, original links and a linked reprint credit. [MIT News reuse policy](https://news.mit.edu/terms-of-use) |
| Mongabay | 7 article paragraphs, Naina Rao's byline, retained inline links and CC BY-ND credit. The separate banner photograph and its caption are outside the text-only review. [Mongabay republication policy](https://news.mongabay.com/copyright/creative-commons/) |
| KPBS / City News Service | 18 paragraphs. This individual copy is for personal, noncommercial reading in the workstation-only review app. Preserve the byline. The AP photo is separate. [KPBS terms](https://www.kpbs.org/terms-of-service) |
| LAist | 12 original paragraphs, Erin Stone's byline, publication notice, date, linked credit and original links. This is one individually selected LAist story in the private review feed. [LAist republication guidelines](https://laist.com/editorial-ethics-and-guidelines/republish) |
| Grist | Fixed, personal-use reader copy from the publisher's downloadable article package. All 10 reporting paragraphs match the original through the ending. The package also supplies three notice/credit paragraphs and their links. The confined local reader renders the text offline. The original HTML package is preserved privately for source verification. [Publisher package](https://grist.org/energy/the-world-doesnt-need-solar-or-wind-it-needs-solar-and-wind/republish/) · [Personal-download terms](https://grist.org/terms/) |
| American Red Cross / The Guardian | Earlier, clearly labelled briefs pending owner-supplied originals. Both frame policies prevent direct embedding on localhost. The Guardian's small personal-site licence is limited to 500 words. The Red Cross service terms restrict automatic acquisition. [Red Cross terms](https://www.redcross.org/terms-of-use.html) · [Guardian open licence](https://www.theguardian.com/info/2022/nov/01/open-licence-terms) |

Each entry carries a few descriptive editorial attributes. For example, Jeremiah performing CPR is a personal action with an observed benefit. MIT's glucose-monitor experiment is early research in health and technology. Funding books for families involves collective action, education and access to services. These attributes describe the story. The owner supplies the score and may explain which details mattered. When preparing future examples, reuse the same attributes when the article supports them, including across source languages. Add an attribute when it captures a genuinely different feature. Keep tentative research and demonstrated outcomes distinct.

## Import a Guardian or Red Cross article

On macOS, copy the whole article text, including its headline and byline, or copy its HTML source as text. Run from the repository root.

```sh
npm run editorial:import -- guardian --clipboard
```

For HTML or text saved as a UTF-8 file, use `--file`. Either input works with either publisher.

```sh
npm run editorial:import -- red-cross --file "/path/to/saved-article.html"
```

Refresh the local review page after a successful import. The article replaces its brief in the same position. Prior scores and reasons remain available under Ratings on the text originally rated.

Add `--preview` to check the title, introduction and available byline, block count and the first and last blocks without saving. If you already imported that story, the preview prints a command to replace the current version. Run it with the same input. If you paste a replacement command that uses `--clipboard`, recopy the article before pressing Return. The command checks that the current version still matches the preview before replacing it. An identical retry is safe.

Structured HTML can retain the original headline, standfirst, byline, linked attribution and ordered text blocks. Plain text works best with blank lines between paragraphs and a separate headline and byline. For body-only copies, the review uses the verified publisher headline. When the copy has no identifiable standfirst, Dobrovinky supplies a short editorial introduction based on the existing review brief. The original article paragraphs follow it. Include the full ending. The importer can detect some incomplete copies, such as a continue-reading prompt or a cut-off sentence. Use the preview to verify the boundaries against what you copied.

The importer reads the selected local input and stores the parsed article in a private, ignored record under `.local/editorial/imports/`. It makes no network requests. There is no need to rebuild the queue to see an import.

## Rebuild the queue

Run from the repository root. Choose a new output filename when comparing with an existing queue. The script refuses to overwrite a file. Generate and validate the new file beside the live one, then rename it atomically. The review server reads the corpus on request. Restart the process when its renderer changes. Ratings stay in separate SQLite storage.

```sh
node --import tsx scripts/editorial/prepare.ts --with-archive .local/editorial/stories.json
```

This uses the existing local research captures, accepted publisher extractors and the individually prepared records in `.local/editorial/originals/`. The manifests bind the record bytes, original URLs and body digests. Altered or missing inputs stop preparation. The rebuild also applies the same Guardian and Red Cross import records as the default review server. It makes no network requests. The explicit historical seven-brief fixture can be rebuilt without private inputs. The active feed uses `--with-archive`.

```sh
node --import tsx scripts/editorial/prepare.ts --briefs-only .local/editorial/briefs.json
```

The manifests in `scripts/editorial/` contain original briefs, source references, descriptive attributes and integrity checks. Full publisher texts, personal ratings and notes stay in the ignored local directory. This calibration batch contributes owner evidence to T-401. Its 200-item evaluation set, hard-negative labels and production screening are still pending.
