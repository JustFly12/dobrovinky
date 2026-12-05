# T-404 bounded saved-input preparation trial

2026-12-05. This offline trial examined only the three single-root captures identified in the [gap diagnosis](T-404-full-input-gap.md). It used the existing saved files and frozen body digests; no source was fetched, no model called, and no label, split, production extractor or owner rating changed. The [screening signoff](T-401-screening-signoff.md) and [evaluator](T-402-offline-evaluation.md) still govern membership and the evidence digest. Case identifiers below are prefixes of the SHA-256 of the entire saved response body, not model-input digests.

| Capture | Observations | Trial outcome |
| --- | --- | --- |
| `32d595a6` | Digest matches the saved filename. One article contains visible prose and two caption elements. No independent full-body correspondence or verified end was established by this trial. | Hold. |
| `db51b620` | Digest matches. The ten ordered visible body paragraphs match the ten ordered text blocks in the saved page's serialized article content exactly after HTML text decoding and whitespace normalization. A separate visible perex is present. The same serialized article contains a four-item gallery and a video component; the visible article has two media-caption containers. | Hold pending reconciliation of media, captions and attribution. Paragraph correspondence alone does not establish a complete full-stage input. |
| `6d708547` | Digest matches. One article contains visible prose, captions and a closing support paragraph. No independent full-body correspondence or verified end was established by this trial. | Hold. |

A plausible narrative ending, the absence of a `rel=next` link, or visible prose by itself does not prove completeness or resolve access and continuation signals. The second case's correspondence is evidence for its text blocks, not independent review of the entire representation. In particular, gallery and video material must be checked against the exact saved capture without retrieving additional material or bypassing a hold. All three remain unresolved; no private full-stage input was assembled and no transformed-input digest or method version is claimed. These observations cannot establish the status of the other eleven held captures or complete benchmark coverage. No result or model performance follows.

A candidate input requires an independently checked complete body, ordered material captions and attribution, identity and access/continuation checks, and a private record binding the original full body SHA-256, transformation version and SHA-256 of the exact resulting input. A second reviewer must compare the complete input against the original before use. Unresolved material remains a hold; no replacement with a summary or alteration of frozen membership is permitted. The separate predeclaration and review requirements in the gap diagnosis remain in force.

## Reproduction

Run from the checkout with installed project dependencies. This reads only the three specified files and reports digests, paragraph counts and the second capture's correspondence; it prints no story text. The check is not a completeness certification.

```sh
node <<'JS'
const fs = require('fs');
const crypto = require('crypto');
const { parseDocument } = require('htmlparser2');
const du = require('domutils');
for (const [version, prefix] of [['v9', '32d595a6'], ['v10', 'db51b620'], ['v11', '6d708547']]) {
  const dir = `.local/editorial/t401-${version}`;
  const matches = fs.readdirSync(dir).filter(name => name.startsWith(prefix) && name.endsWith('.html'));
  if (matches.length !== 1) throw Error(`Expected one capture for ${prefix}`);
  const bytes = fs.readFileSync(`${dir}/${matches[0]}`);
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  if (matches[0] !== `${sha}.html`) throw Error(`Digest mismatch for ${prefix}`);
  const doc = parseDocument(bytes.toString('utf8'));
  const tags = du.findAll(node => !!node.name, doc.children);
  const articles = tags.filter(node => node.name === 'article');
  if (articles.length !== 1) throw Error(`Expected one article for ${prefix}`);
  const article = articles[0];
  const norm = node => du.textContent(node).replace(/\s+/g, ' ').trim();
  const paragraphs = du.findAll(node => node.name === 'p', article.children).map(norm).filter(Boolean);
  const result = { prefix, sha256: sha, articles: articles.length, paragraphs: paragraphs.length };
  if (prefix === 'db51b620') {
    const script = tags.find(node => node.attribs?.id === '__NEXT_DATA__');
    const data = JSON.parse(du.textContent(script)).props.pageProps.article;
    const text = data.content.filter(item => item.type === 'Text')
      .map(item => norm(parseDocument(item.data.html)));
    result.serializedTextBlocks = text.length;
    result.allBodyBlocksMatchInOrder = text.length === paragraphs.length - 1 &&
      text.every((value, i) => value === paragraphs[i + 1]);
    result.galleryItems = data.content.find(item => item.type === 'GalleryComponent').data.gallery.multimedia.length;
    result.videoComponents = data.content.filter(item => item.type === 'VideoComponent').length;
    result.renderedMediaCaptionContainers = du.findAll(node =>
      node.attribs?.class?.split(/\s+/).includes('media-caption'), article.children).length;
  }
  console.log(JSON.stringify(result));
}
JS
```
