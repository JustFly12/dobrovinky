# T-405: Chuck Norris source candidates

Checked 2026-11-30. This is a small, manual review set, not an approved source, automatic collector, publication feed, or estimate of supply. The owner requested an additional Chuck Norris source and permits translations; the existing publication holds still apply.

## Sources and review candidates

[chucknorris.io](https://github.com/chucknorris-io/chuck-api) describes its free service as a hand-curated collection. Its own README demonstrates a stable ID and item URL; the [item page](https://api.chucknorris.io/jokes/bwoz2uwsqnwmyawyxdvo1w) independently displays that example. The site disclaims affiliation with Chuck Norris and describes its material as satire. This is an identified *collection*, not proof of the original author. The repository says its distribution is GPL-3.0; that statement does not establish authorship or a license for every submitted joke or its translation. No individual text reuse or translation grant was verified. Informational rights caveat only; no source contact was made.

[BestVtip.cz](https://bestvtip.cz/hledat) lists a Chuck Norris category and its [individual item](https://bestvtip.cz/vtipy-chuck-norris/kdyz-chuck-norris-navstivil-va-gdb1wizm) supplies an original Czech candidate. The listing's 289 category count observed in search indexing is not a count of unique, suitable, fitting, or approved jokes. No individual reuse license was verified. The existing [source assessment](jokes.md) documents source access and attribution limitations. Individual category membership does not establish suitability.

| Source | Item ID | Original UTF-8 SHA-256 | Review state |
|---|---|---|---|
| [chucknorris.io](https://api.chucknorris.io/jokes/bwoz2uwsqnwmyawyxdvo1w) | `bwoz2uwsqnwmyawyxdvo1w` | `90c8b4d6a890ace05499bfb8426c10ebad2051ee3faed8109c71b0eae8d780a5` | English original, separate Czech draft translation; held |
| [BestVtip.cz](https://bestvtip.cz/vtipy-chuck-norris/kdyz-chuck-norris-navstivil-va-gdb1wizm) | `gdb1wizm` | `d7bec55953163bee0b196cbbb3e34a974f22ee3c477fa80e84a4fe3347bb0e19` | Czech original; held |

The owner-readable ignored local file `.local/tasks/t405-chuck/review.json` contains the exact originals and the separate Czech draft for side-by-side manual review. The English draft preserves the game's name and the sense of completing it. These two convenience examples appeared free of obvious adult or violent material, but religion is involved in the second, and neither is an editorial approval. Source content can change; these hashes bind the observed text, not future responses. Each observed original and the draft passed the existing deterministic `validateJokeFit` on 2026-11-30; this is only typography, not a quality, fidelity, rights or publication decision. One adjacent chucknorris.io example contained crude bodily humor, demonstrating that the collection is not uniformly family-suitable.

## Offline handoff and boundaries

This review file is deliberately **not** an input to `jokes-import`. The existing importer accepts captured HTML for known adapters, and managed jokes need current source-extraction proof bound to exact original text. Search-indexed snippets and a translated string are not captured-HTML proof, and the current original-Czech/verbatim contract does not describe how a translation becomes eligible. Importing the draft as a source original would misrepresent provenance. No database, source configuration, approvals, pool or public projection was changed; no live API call, key, paid service or automated source activation was used.

For a future implementation, first record the owner decision in the current requirements and define an independently reviewed translation contract: retain the unchanged source-language original and source URL, bind a separate Czech translation and fidelity/quality decision to the original digest, preserve explicit holds and source withdrawal, then run fit on the displayed Czech text and duplicate/rotation checks before any publication. A trusted operator may review the local file now. A separate adapter and tests, with appropriate current source capture and access checks, are required before import. Neither a source category nor the present note authorizes unattended publication.
