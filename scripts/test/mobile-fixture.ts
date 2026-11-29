import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { categories } from '../../app/categories';
import articles from '../../fixtures/news/articles.json';
import pairs from '../../fixtures/article-versions/paired.json';
import jokeFixtures from '../../docs/research/joke-fixtures.json';
import { createMigrator } from '../../lib/db/migrator';
import { renditionRoles, type PublicArticle, type TextVersion } from '../../lib/db/types';
import { feedClock } from '../../lib/feed/assemble';

export const fixtureTime = Date.UTC(2026, 10, 29, 12);
export const offlineMediaOrigin = 'https://offline-media.example.org';
export const bulkCategoryId = 'offline-animals';
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const notice = 'Strojově asistovaný překlad do češtiny. Jde o fiktivní ukázku.';
const visualBody = [
  'Tento smyšlený příběh vznikl jako ukázka podoby článku v Dobrovinkách. Fotografie slouží pouze jako ilustrace a nezachycuje popisovanou událost.',
  'V ukázce se lidé zastaví, aby si všimli svého okolí a podělili se o své postřehy. Každý přitom objeví něco trochu jiného.',
  'Nakonec se domluví, že se k podobnému pozorování někdy vrátí. Celý článek je fiktivní a neslouží jako zpravodajství.',
];

type Projection = Omit<PublicArticle, 'category' | 'releaseSeq' | 'releasedAt'>;

function version(language: string, text: { headline: string; perex: string; caption: string; body: string[] }): TextVersion {
  return { language, headline: text.headline, perex: text.perex, captions: [text.caption], paragraphs: text.body };
}

function visualArticles() {
  // This is the accepted display order, including the lower wide section before suggestions.
  return [...articles.slice(0, 34), ...articles.slice(40), ...articles.slice(34, 40)].map((row): Projection => {
    const pair = pairs[row.slug as keyof typeof pairs];
    const paired = pair && pair.status === 'ready' && 'cs' in pair ? pair : undefined;
    const czech = version('cs', paired?.cs ?? { headline: row.title, perex: row.perex, caption: row.image.alt, body: visualBody });
    const { image } = row;
    return { id: row.id, slug: row.slug, categoryId: row.categoryId,
      headline: czech.headline, perex: czech.perex, czech,
      original: paired ? version(paired.language, paired.original) : null,
      translationNotice: paired ? notice : null,
      publisher: { name: paired?.publisher ?? 'Dobrovinky – ukázka', url: paired?.sourceUrl ?? 'https://example.com/demo', publishedAt: null, byline: null },
      image: { id: `g2-fixture:${row.id}`, alt: image.alt, credit: image.credit, sourcePageUrl: image.sourceUrl,
        creator: image.creator, license: image.license, licenseUrl: image.licenseUrl, illustration: true,
        digest: image.sha256, dHash: image.sha256.slice(0, 16), normalizedUrl: image.imageSourceUrl,
        renditions: renditionRoles.map(role => ({ role, url: image.src, digest: image.sha256, width: image.width, height: image.height })) },
    };
  });
}

async function syntheticArticle(index: number, mediaDir: string): Promise<Projection> {
  const slug = `offline-${index}`;
  const raw = Buffer.from(hash(slug), 'hex');
  const pixels = Buffer.alloc(24 * 16 * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = raw[i % raw.length];
  const bytes = await sharp(pixels, { raw: { width: 24, height: 16, channels: 3 } }).webp({ lossless: true }).toBuffer();
  const digest = hash(bytes);
  writeFileSync(join(mediaDir, digest + '.webp'), bytes, { flag: 'wx' });
  const headline = `Syntetický testovací článek ${index}`, perex = `Text pro ověření pořadí a stránkování (${index}).`;
  return { id: slug, slug, categoryId: bulkCategoryId, headline, perex, original: null, translationNotice: null,
    czech: { language: 'cs', headline, perex, paragraphs: ['Celý text vznikl jako kontrolní obsah pro místní test databáze.'], captions: ['Syntetický obrazec.'] },
    publisher: { name: 'Místní testovací vydavatel', url: `https://publisher.example.org/${slug}`, publishedAt: fixtureTime, byline: null },
    image: { id: `offline-image-${index}`, alt: 'Syntetický obrazec', credit: 'Místní testovací fotografie', sourcePageUrl: `https://asset.example.org/${slug}`,
      creator: null, license: null, licenseUrl: null, illustration: true, illustrationCaption: 'Ilustrační foto',
      digest, dHash: hash(slug).slice(0, 16), normalizedUrl: `https://asset.example.org/${slug}.webp`,
      renditions: renditionRoles.map(role => ({ role, url: `${offlineMediaOrigin}/${digest}/${role}.webp`, digest, width: 24, height: 16 })) },
  };
}

export async function makeMobileFixture(file: string, mode: 'visual' | 'empty' | 'bulk', mediaDir?: string) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  closeSync(openSync(file, 'wx', 0o600));
  const migrator = createMigrator({ kind: 'local', filename: file }, () => fixtureTime);
  try { await migrator.migrate(); } finally { migrator.close(); }
  if (mode === 'empty') return;
  let rows: Projection[];
  if (mode === 'visual') rows = visualArticles();
  else {
    if (!mediaDir) throw new Error('Bulk fixture requires a local media directory');
    mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
    rows = [];
    for (let index = 500; index >= 1; index--) rows.push(await syntheticArticle(index, mediaDir));
  }
  const db = new DatabaseSync(file);
  try {
    db.exec('BEGIN IMMEDIATE');
    const putCategory = db.prepare('INSERT INTO public_category VALUES (?,?,?,?)');
    for (const category of categories) {
      putCategory.run(category.id, category.id, category.label, null);
      for (const child of category.children ?? []) {
        const id = mode === 'bulk' && child.id === 'zvirata' ? bulkCategoryId : child.id;
        putCategory.run(id, child.id, child.label, category.id);
      }
    }
    const put = db.prepare(`INSERT INTO public_article (id,slug,category_id,release_seq,released_at,headline,perex,image,publisher,czech,original,translation_notice,delivery_verified)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`);
    const member = db.prepare('INSERT INTO public_category_member VALUES (?,?,?)');
    for (const [position, row] of rows.entries()) {
      const seq = rows.length - position;
      put.run(row.id, row.slug, row.categoryId, seq, fixtureTime - (position + 1) * 900_000,
        row.headline, row.perex, JSON.stringify(row.image), JSON.stringify(row.publisher), JSON.stringify(row.czech),
        row.original ? JSON.stringify(row.original) : null, row.translationNotice);
      member.run(row.categoryId, row.id, seq);
      if (['zvirata', 'planeta', bulkCategoryId].includes(row.categoryId)) member.run('priroda', row.id, seq);
    }
    {
      const { jokeBucket } = feedClock(fixtureTime);
      db.prepare("INSERT INTO public_joke_pool_state VALUES (1,?,'[]','offline-fixture')").run(jokeBucket);
      db.exec('INSERT INTO public_joke_sequence VALUES (1,0,1); INSERT INTO public_joke_bucket VALUES (1,0,0,1)');
      const joke = db.prepare('INSERT INTO public_joke_pool VALUES (1,?,?,?,?,?)');
      for (const [index, row] of jokeFixtures.fixtures.slice(0, 2).entries()) {
        joke.run(index, `g2-fixture:joke:${index}`, row.text, 'Alík.cz', row.source_page);
      }
    }
    db.prepare('UPDATE public_state SET revision=1,last_release_seq=?,last_release_at=?').run(rows.length, fixtureTime - 900_000);
    db.exec('COMMIT');
  } finally { db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, file] = process.argv.slice(2);
  if (mode !== 'visual' || !file) throw new Error('Usage: npm run db:seed-mobile -- visual FILE');
  void makeMobileFixture(file, mode).then(() => console.log('Created a dedicated G2 fixture database.'));
}
