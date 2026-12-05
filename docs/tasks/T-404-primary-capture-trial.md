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

## Remaining template and metadata holds

2026-12-05. A final bounded offline inspection covers the three unrecognized-template captures and two URL metadata holds from the [gap diagnosis](T-404-full-input-gap.md). Each frozen manifest pointer resolves to bytes with its exact `body_sha256`. For all five, the saved canonical URL exactly equals the frozen source URL. The first three also have an exactly equal `og:url`. In the two Guardian captures, `og:url` differs only in scheme (`http` rather than `https`); the host, path and remaining URL components match. This explains the guard failure but does not independently establish a complete, accessible article or justify changing the guard.

| Body SHA-256 prefix | Saved structural evidence | Disposition |
| --- | --- | --- |
| `58eb7fcd` | One `blog-section-text` container has 18 nonempty paragraphs; the reproduction found no string-valued structured `articleBody` to compare. | Hold: complete ordered story boundaries, any external captions and attribution, and independent completeness are unresolved. |
| `a9b6cfcf` | The `main-content` container has 23 nonempty paragraphs, six headings, one block quote and five caption text/credit pairs. | Hold: story versus surrounding content, complete ordering of the five caption/credit pairs, attribution and completeness are unresolved. |
| `a70a5cb6` | The `page_main` container has 24 nonempty paragraphs, eight headings and an iframe. | Hold: the media's material content and the article boundary, attribution and completeness are unresolved. |
| `bff9d4af` | The marked article-body container has 13 nonempty paragraphs; two `figcaption` elements exist elsewhere in the saved document. | Hold: captions, credits and article boundary need complete reconciliation. |
| `7eacc416` | The marked article-body container has 15 nonempty paragraphs, including a blockquote inside a figure; one `figcaption` exists in the document. | Hold: embedded material, caption/credit, story boundary and completeness need reconciliation. |

These are DOM descendant counts, not a visibility-certified transcription: nested elements can overlap, and a container can include navigation or related material. The narrowly scoped root-text search below found no occurrences of the selected English access and continuation phrases in any of the five roots, and no document `link rel=next`. This is a limited signal, not proof of unrestricted access or a complete ending; restrictions and continuations can use different text, be elsewhere, or be absent from the capture. No candidate or transformed-input digest was produced. All 14 previously held cases remain held; the only previously accepted full input remains one of 15, with no full-coverage reservation or model-performance claim. Independent review, the frozen split and the predeclared representation conditions still apply before any prepared input could be used.

### Reproduction of remaining five

Run in the checkout with installed dependencies. It reads only the five frozen pointers and prints hashes as match booleans, metadata relationships, structural counts and limited signal counts; it emits no article text. It checks DOM contents, not visual rendering or completeness.

```sh
node <<'JS'
const fs = require('fs');
const crypto = require('crypto');
const { parseDocument } = require('htmlparser2');
const du = require('domutils');
const cases = [['v9','58eb7fcd'], ['v11','a9b6cfcf'], ['v12','a70a5cb6'],
  ['v12','bff9d4af'], ['v12','7eacc416']];
for (const [v, prefix] of cases) {
  const rows = JSON.parse(fs.readFileSync(`fixtures/editorial-calibration/t401-increment-${v}.json`)).rows;
  const matches = rows.filter(r => r.body_sha256?.startsWith(prefix));
  if (matches.length !== 1) throw Error(`Expected one frozen pointer for ${prefix}`);
  const row = matches[0], bytes = fs.readFileSync(row.pointer.body);
  const hashMatch = crypto.createHash('sha256').update(bytes).digest('hex') === row.body_sha256;
  if (!hashMatch) throw Error(`Hash mismatch for ${prefix}`);
  const doc = parseDocument(bytes.toString('utf8'));
  const nodes = du.findAll(n => !!n.name, doc.children);
  const attr = (n, k) => n?.attribs?.[k] || '';
  const text = n => du.textContent(n).replace(/\s+/g, ' ').trim();
  const canonical = attr(nodes.find(n => n.name === 'link' && attr(n, 'rel') === 'canonical'), 'href');
  const og = attr(nodes.find(n => n.name === 'meta' && attr(n, 'property') === 'og:url'), 'content');
  const sourceUrl = new URL(row.source_url), ogUrl = new URL(og);
  const sameExceptScheme = sourceUrl.host === ogUrl.host && sourceUrl.pathname === ogUrl.pathname &&
    sourceUrl.search === ogUrl.search && sourceUrl.hash === ogUrl.hash;
  const roots = nodes.filter(n => prefix === '58eb7fcd' ? attr(n, 'class').split(/\s+/).includes('blog-section-text') :
    prefix === 'a9b6cfcf' ? attr(n, 'id') === 'main-content' :
    prefix === 'a70a5cb6' ? attr(n, 'id') === 'page_main' :
    attr(n, 'class').includes('article-body-commercial-selector'));
  if (roots.length !== 1) throw Error(`Expected one inspection container for ${prefix}`);
  const descendants = du.findAll(n => !!n.name, roots[0].children);
  const rootText = text(roots[0]);
  const count = re => (rootText.match(re) || []).length;
  const structuredBodies = [];
  for (const script of nodes.filter(n => n.name === 'script' && attr(n, 'type') === 'application/ld+json')) {
    try {
      const visit = x => {
        if (!x || typeof x !== 'object') return;
        if (typeof x.articleBody === 'string') structuredBodies.push(x.articleBody.length);
        Object.values(x).forEach(visit);
      };
      visit(JSON.parse(du.textContent(script)));
    } catch { /* malformed structured data is not evidence of completeness */ }
  }
  console.log(JSON.stringify({ prefix, hashMatch, canonicalMatches: canonical === row.source_url,
    ogMatches: og === row.source_url, ogSameExceptScheme: sameExceptScheme,
    sourceScheme: sourceUrl.protocol, ogScheme: ogUrl.protocol,
    rootParagraphs: descendants.filter(n => n.name === 'p' && text(n)).length,
    rootHeadings: descendants.filter(n => /^h[1-6]$/.test(n.name)).length,
    rootCaptionTexts: descendants.filter(n => attr(n, 'class').split(/\s+/).includes('rplm-caption__text')).length,
    rootCaptionCredits: descendants.filter(n => attr(n, 'class').split(/\s+/).includes('rplm-caption__credit')).length,
    rootBlockquotes: descendants.filter(n => n.name === 'blockquote').length,
    rootFigures: descendants.filter(n => n.name === 'figure').length,
    rootIframes: descendants.filter(n => n.name === 'iframe').length,
    documentFigcaptions: nodes.filter(n => n.name === 'figcaption').length,
    structuredBodyLengths: structuredBodies,
    accessPhraseMatches: count(/subscribe|subscription|sign in|log in|members only|paywall|premium/ig),
    continuationPhraseMatches: count(/continue reading|read more|next page|page \d+ of \d+/ig),
    nextLinks: nodes.filter(n => n.name === 'link' && attr(n, 'rel') === 'next').length }));
}
JS
```
