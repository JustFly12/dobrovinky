import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { computeExtractionDigest } from '../../lib/db/discovery';
import { computeTranslationEvidenceDigest } from '../../lib/db/publication';
import { createWriter } from '../../lib/db/writer';
import type { Fence, PreparedTranslation, ReviewInput, TextVersion } from '../../lib/db/types';
import { renderMobileRaster, recipeVersion } from '../../lib/images/recipes';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const defaultMediaDeliveryBase = 'https://offline-media.example.org';
const review = (id: string): ReviewInput => ({
  id, rubricVersion: 'fixture', promptVersion: 'fixture', model: 'offline', schemaVersion: 1, attempt: 0,
  stress: 0, interest: 4, novelty: 4, credibility: 4, confidence: 1, flags: [], tags: [], reasons: [], rawDecision: 'pass', decision: 'pass',
});

type ArticleOptions = { headline?: string; alt?: string; publisherImage?: boolean; publisher?: { id: string; domain: string } };

export async function publishedFixture(file: string, directory: string, clock: () => number, mediaDeliveryBase = defaultMediaDeliveryBase) {
  const writer = createWriter({ kind: 'local', filename: file }, { clock, mediaDeliveryOrigin: mediaDeliveryBase });
  const close = () => writer.close();
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const fence = (await writer.claim({ job: 'offline-fixture', owner: 'test', dueAt: clock(), ttlMs: 3_600_000 }))!;
    await writer.putPublisher({ id: 'p', domain: 'publisher.example.org', name: 'Místní testovací vydavatel', language: 'en', enabled: true, revision: 1 });
    for (const id of ['news-one', 'news-two', 'image']) {
      await writer.putSource({ id, kind: id === 'image' ? 'image' : 'news', adapterKey: 'offline', adapterVersion: 'fixture',
        url: `https://${id}.example.org/offline`, language: 'en', attribution: 'Místní testovací zdroj', enabled: true, revision: 1 });
    }
    await writer.putCategory(fence, { id: 'parent-not-slug', slug: 'veda', label: 'Věda', active: true });
    await writer.putCategory(fence, { id: 'child-not-slug', slug: 'vesmir', label: 'Vesmír', parentId: 'parent-not-slug', active: true });
    return { writer, fence, close, schedule: (slug: string, sourceId: string, options: ArticleOptions = {}) => prepare(slug, sourceId, directory, writer, fence, clock(), options, mediaDeliveryBase) };
  } catch (error) { close(); throw error; }
}

async function prepare(slug: string, sourceId: string, directory: string, writer: ReturnType<typeof createWriter>, fence: Fence, now: number, options: ArticleOptions, mediaDeliveryBase: string) {
  const publisher = options.publisher ?? { id: 'p', domain: 'publisher.example.org' };
  const url = `https://${publisher.domain}/${slug}`;
  const original: TextVersion = { language: 'en', headline: `Original ${slug}`, perex: 'Original synthetic preview',
    paragraphs: ['First complete paragraph.', 'Second complete paragraph.'], captions: [options.publisherImage ? 'Photograph supplied by the publisher.' : 'Synthetic illustration.', 'Second photo caption.'] };
  let item = await writer.upsertItem(fence, sourceId, { id: slug, publisherId: publisher.id, canonicalUrl: url,
    headline: original.headline, description: original.perex, language: original.language, observedAt: now,
    contentDigest: hash(`discovery:${slug}`), cluster: { id: `cluster-${slug}`, fingerprint: hash(slug), headlineTokens: slug } });
  const commit = async (result: Parameters<typeof writer.commitStage>[1]['result']) => {
    item = await writer.commitStage(fence, { itemId: item.id, expectedStage: item.stage,
      expectedRevision: item.revision, inputDigest: item.inputDigest, result });
  };
  await commit({ kind: 'prefilter', decision: 'pass' });
  await commit({ kind: 'summary', review: review(`summary-${slug}`) });
  const fetch = await writer.reserveArticleFetch(fence, item);
  const bodyDigest = hash(`response:${slug}`);
  await writer.finishArticleFetch(fence, fetch.id, { kind: 'received', bodyDigest });
  const extraction = { ...original, id: `extract-${slug}`, fetchAttemptId: fetch.id, adapterVersion: 'fixture', bodyDigest,
    outcome: 'clean' as const, sourceUrl: url, byline: 'Testovací autorka', publishedAt: now - 60_000 };
  const extractedDigest = computeExtractionDigest(extraction);
  await commit({ kind: 'extraction', extraction: { ...extraction, extractedDigest } });
  const fullReviewId = `full-${slug}`;
  await commit({ kind: 'full', review: review(fullReviewId) });

  const raster = await fixtureRaster(slug);
  const day = Math.floor(now / 86_400_000) * 86_400_000;
  await writer.observeQuota(fence, { period: 'offline', startsAt: day, endsAt: day + 86_400_000,
    measuredAt: now, validUntil: now + 60_000, allocatedBytes: 8_000_000_000, measuredPhysicalBytes: 0,
    historicalPeakBytes: 0, classALimit: 100, classBLimit: 100, usedAUpperBound: 0, usedBUpperBound: 0, recoveryA: 2, recoveryB: 2 });
  const manifest = [];
  for (const rendition of raster.renditions) {
    const key = `offline/${rendition.sha256}.webp`;
    const id = `upload-${slug}-${rendition.role}`;
    const attempt = await writer.reserveObject(fence, { id, period: 'offline', kind: 'put', key, bytes: rendition.bytes.length, digest: rendition.sha256 });
    if (!attempt.created) throw new Error('Offline object unexpectedly already exists');
    await writeFile(join(directory, rendition.sha256 + '.webp'), rendition.bytes, { flag: 'wx' });
    await writer.settleObject(fence, id, { kind: 'confirmed' });
    manifest.push({ role: rendition.role, objectKey: key, url: `${mediaDeliveryBase}/${rendition.sha256}/${rendition.role}.webp`,
      digest: rendition.sha256, bytes: rendition.bytes.length, width: rendition.width, height: rendition.height, recipeVersion });
  }
  const imageId = `img-${slug}`, imageReviewId = `photo-${slug}`;
  const assetUrl = `https://image.example.org/${slug}`;
  const alt = options.alt ?? 'Místní testovací obrazec';
  await writer.commitImage(fence, { item, renditions: manifest, review: review(imageReviewId),
    selection: { categoryId: 'child-not-slug', sourceRevision: 1, storyAlt: alt },
    image: {
      id: imageId, ...(options.publisherImage ? { origin: 'publisher', sourceId, itemId: item.id } : { origin: 'commons', sourceId: 'image' }),
      sourcePageUrl: assetUrl, assetUrl, normalizedUrl: assetUrl,
      digest: raster.fingerprint.sha256, dHash: raster.fingerprint.dHash, width: raster.fingerprint.width, height: raster.fingerprint.height,
      focalX: 0.5, focalY: 0.5, alt: 'Místní testovací obrazec', creator: 'Testovací fotograf', credit: 'Místní testovací foto', license: 'CC0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', illustration: !options.publisherImage, family: slug,
    },
  });
  const headline = options.headline ?? `Syntetický redakční test ${slug}`;
  const evidence = { id: `cs-${slug}`, extractionId: extraction.id, extractionDigest: extractedDigest, fullReviewId,
    language: 'cs', headline, perex: 'Zveřejněný český perex z uloženého překladu.', paragraphs: ['První celý odstavec.', 'Druhý celý odstavec.'],
    captions: [options.publisherImage ? 'Fotografie od vydavatele.' : 'Popisek ilustračního obrázku.', 'Druhý popisek fotografie.'], model: 'offline', modelVersion: 'fixture' };
  const translation: PreparedTranslation = { ...evidence, fidelityDigest: computeTranslationEvidenceDigest(evidence),
    deterministicFidelity: 'pass', semanticFidelity: 'pass' };
  const article = await writer.prepareArticle(fence, { id: slug, slug, item, categoryId: 'child-not-slug', imageId, imageReviewId,
    summaryReviewId: `summary-${slug}`, fullReviewId, policyVersion: 'fixture', tags: [], originalId: `original-${slug}`, translation });
  await writer.schedule(fence, { articleId: slug, expectedRevision: article.revision, dueAt: now, policyVersion: 'fixture' });
  return { slug, headline, manifest };
}

async function fixtureRaster(slug: string) {
  // Enlarged low-frequency colored blocks create distinct, well-compressing offline renditions.
  const seed = Buffer.from(hash(slug), 'hex');
  const width = 15, height = 10, pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = seed[i % seed.length];
  const input = await sharp(pixels, { raw: { width, height, channels: 3 } }).resize(1200, 800, { kernel: 'nearest' }).png().toBuffer();
  const rendered = await renderMobileRaster(input, { x: 0.5, y: 0.5 });
  if (rendered.status !== 'ok') throw new Error(`Offline image was not prepared: ${rendered.reason}`);
  return rendered;
}
