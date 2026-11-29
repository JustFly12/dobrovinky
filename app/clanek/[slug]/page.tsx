import { notFound } from 'next/navigation';
import type { TextVersion } from '../../../lib/db/types';
import { isVisualImage, renderedImage } from '../../../lib/web/media';
import { MobileShell } from '../../mobile-shell';
import { readPage, validSlug } from '../../reader-page';
import Article from './article';

export const dynamic = 'force-dynamic';

const date = new Intl.DateTimeFormat('cs', { timeZone: 'Europe/Prague', dateStyle: 'long', timeStyle: 'short' });
const languages = new Intl.DisplayNames(['cs'], { type: 'language' });

const isCzech = (language: string) => language.split('-')[0].toLowerCase() === 'cs';

function languageName(language: string) {
  try { return languages.of(language) ?? language; } catch { return language; }
}

function complete(version: TextVersion) {
  return version.headline.trim() && version.perex.trim() && version.paragraphs.length > 0 && version.paragraphs.every(p => p.trim());
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const page = await readPage({ kind: 'article', slug: validSlug((await params).slug) });
  if (page?.kind !== 'article') notFound();
  const { article, catalog } = page;
  const { czech, original, publisher } = article;
  const image = renderedImage(article.image, 'article-lead');
  if (!image || !isCzech(czech.language) || !complete(czech)) notFound();
  if (original && (isCzech(original.language) || !complete(original) || !article.translationNotice ||
    original.paragraphs.length !== czech.paragraphs.length || original.captions.length !== czech.captions.length)) notFound();
  const fixture = isVisualImage(article.image);
  const timestamp = publisher.publishedAt ?? article.releasedAt;
  const translation = original && article.translationNotice ? {
    languageName: languageName(original.language),
    notice: article.translationNotice,
    original,
  } : undefined;
  return <MobileShell catalog={catalog}><Article czech={czech} translated={translation} fixture={fixture}
    photo={{ ...image, credit: article.image.credit, creator: article.image.creator, sourceUrl: article.image.sourcePageUrl,
      license: article.image.license, licenseUrl: article.image.licenseUrl, illustrationCaption: fixture ? undefined : article.image.illustrationCaption }}
    publisher={publisher} date={fixture ? undefined : { iso: new Date(timestamp).toISOString(), label: publisher.publishedAt !== null ? date.format(timestamp) : `Vydáno v Dobrovinkách ${date.format(timestamp)}` }} /></MobileShell>;
}
