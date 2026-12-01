import { notFound } from 'next/navigation';
import { CzechEditionNotice } from '../../../lib/db/editorial-evidence';
import type { TextVersion } from '../../../lib/db/types';
import { illustrationLabel, isVisualImage, renderedImage } from '../../../lib/web/media';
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
  const notice = article.editionScope ? CzechEditionNotice[article.editionScope] : article.translationNotice;
  if (original && (isCzech(original.language) || !complete(original) || !notice ||
    (!article.editionScope && original.paragraphs.length !== czech.paragraphs.length) || original.captions.length !== czech.captions.length)) notFound();
  const fixture = isVisualImage(article.image);
  const timestamp = publisher.publishedAt ?? article.releasedAt;
  const translation = original ? {
    languageName: languageName(original.language),
    original,
  } : undefined;
  return <MobileShell catalog={catalog}><Article czech={czech} translated={translation} notice={notice} fixture={fixture}
    photo={{ ...image, credit: article.image.credit, creator: article.image.creator, sourceUrl: article.image.sourcePageUrl,
      license: article.image.license, licenseUrl: article.image.licenseUrl, illustrationCaption: illustrationLabel(article.image) }}
    publisher={publisher} date={fixture ? undefined : { iso: new Date(timestamp).toISOString(), label: publisher.publishedAt !== null ? date.format(timestamp) : `Vydáno v Dobrovinkách ${date.format(timestamp)}` }} /></MobileShell>;
}
