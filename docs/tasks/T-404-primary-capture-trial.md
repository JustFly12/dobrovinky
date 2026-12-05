# T-404 multiple-root capture preparation checkpoint

2026-12-05. This bounded offline check examined the six multiple-root captures identified in the [gap diagnosis](T-404-full-input-gap.md), using their v8, v11 and v12 frozen manifest pointers. It read no ratings, made no network or model calls, and did not change membership, labels or the production extractor. Each entire saved response matches its manifest `body_sha256`; each manifest source URL exactly matches both saved canonical and `og:url` metadata. This corroborates the saved page identity but does not independently certify the complete article. The [frozen selection](T-401-screening-signoff.md), [evaluation contract](T-402-offline-evaluation.md), and [preparation conditions](T-404-full-input-preparation-trial.md) remain authoritative.

| Body SHA-256 prefix | Saved DOM evidence | Disposition |
| --- | --- | --- |
| `db7c9c86` | Four article elements; three nested in the first. The first includes 21 nonempty paragraph elements, one `figcaption`, and two h1–h3 elements. | Hold: the containing root includes non-story material; the exact story end, captions and attribution were not reconciled against an independent complete representation. |
| `e78d1293` | Two article elements; one nested. The first has 15 nonempty paragraphs, one `figcaption` and one embedded media element. | Hold: boundaries and embedded media, captions and attribution are unresolved; identity alone cannot establish complete input. |
| `5803762c` | Two article elements, one nested. The outer contains 64 nonempty paragraphs and 11 `figcaption` elements; the inner contains most but not all outer content. | Hold: the relationship between outer and inner story content, captions and attribution requires complete reconciliation. |
| `d6a162ce` | Thirteen article elements; the first has 10 nonempty paragraphs, one `figcaption` and two h1–h3 elements; other roots are separate. | Hold: the first root includes an additional related heading; exact story boundaries, caption/attribution and completeness are unresolved. |
| `841e7b96` | Thirteen article elements; the first has seven nonempty paragraphs and no `figcaption` elements. | Hold: absence of a `figcaption` does not exclude other media captions; independent completeness, attribution and access/continuation checks remain unresolved. |
| `151998b5` | Thirteen article elements; the first has four nonempty paragraphs and no `figcaption` elements. | Hold: the exact end, other caption/attribution forms and independent completeness and access/continuation evidence remain unresolved. |

Counts describe parsed DOM descendants, not a visibility filter or a selection of story text. They may include related content and do not prove that a page has no access restriction or continuation. The URL checks compare in-capture metadata to the frozen manifest URL; canonical and social metadata can share a source and are not two independent proofs of completeness. No candidate was assembled and no transformed-input digest is claimed. All six remain held pending complete comparison of ordered source paragraphs, material captions and attribution, story identity and bounds, and access/continuation evidence; an independent reviewer must verify any exact private candidate before use. This checkpoint does not change the prior one-of-15 full-input coverage or prove the aggregate reservation, and gives no model-performance result.

## Reproduction

Run from the checkout with installed dependencies and the six saved captures. This compares exact body bytes with each frozen pointer and prints only booleans and structural counts, never story text. It does not certify completeness. The first article is counted only for inspection, not selected as an input.

```sh
node <<'JS'
const fs = require('fs');
const crypto = require('crypto');
const { parseDocument } = require('htmlparser2');
const du = require('domutils');
for (const [v, prefix] of [['v8','db7c9c86'], ['v8','e78d1293'],
  ['v11','5803762c'], ['v12','d6a162ce'], ['v12','841e7b96'], ['v12','151998b5']]) {
  const rows = JSON.parse(fs.readFileSync(`fixtures/editorial-calibration/t401-increment-${v}.json`)).rows;
  const matches = rows.filter(row => row.body_sha256?.startsWith(prefix));
  if (matches.length !== 1) throw Error(`Expected one frozen pointer for ${prefix}`);
  const row = matches[0];
  const bytes = fs.readFileSync(row.pointer.body);
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  if (sha !== row.body_sha256) throw Error(`Body digest mismatch for ${prefix}`);
  const doc = parseDocument(bytes.toString('utf8'));
  const nodes = du.findAll(node => !!node.name, doc.children);
  const articles = nodes.filter(node => node.name === 'article');
  if (!articles.length) throw Error(`No article element for ${prefix}`);
  const descendants = du.findAll(node => !!node.name, articles[0].children);
  const attr = (node, key) => node?.attribs?.[key];
  const canonical = nodes.find(node => node.name === 'link' && attr(node, 'rel') === 'canonical');
  const og = nodes.find(node => node.name === 'meta' && attr(node, 'property') === 'og:url');
  const nonempty = node => du.textContent(node).replace(/\s+/g, ' ').trim().length > 0;
  console.log(JSON.stringify({ prefix, hashMatch: true,
    canonicalMatches: attr(canonical, 'href') === row.source_url,
    ogMatches: attr(og, 'content') === row.source_url,
    articleRoots: articles.length,
    nestedRoots: descendants.filter(node => node.name === 'article').length,
    primaryParagraphs: descendants.filter(node => node.name === 'p' && nonempty(node)).length,
    primaryFigcaptions: descendants.filter(node => node.name === 'figcaption').length,
    primaryMedia: descendants.filter(node => ['video','audio','iframe'].includes(node.name)).length,
    primaryHeadings: descendants.filter(node => /^h[1-3]$/.test(node.name)).length }));
}
JS
```
