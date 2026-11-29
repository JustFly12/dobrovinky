import { notFound } from 'next/navigation';
import articles from '../../../fixtures/news/articles.json';
import paired from '../../../fixtures/article-versions/paired.json';
import Article from './article';

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const version = paired[slug as keyof typeof paired];
  // A foreign article is never shown until its Czech translation is ready.
  if (version && version.status !== 'ready') notFound();
  const story = articles.find(item => item.slug === slug);
  if (!story) notFound();
  const czech = version && 'cs' in version ? version.cs : {
    headline: story.title,
    perex: story.perex,
    caption: story.image.alt,
    body: [
      'Tento smyšlený příběh vznikl jako ukázka podoby článku v Dobrovinkách. Fotografie slouží pouze jako ilustrace a nezachycuje popisovanou událost.',
      'V ukázce se lidé zastaví, aby si všimli svého okolí a podělili se o své postřehy. Každý přitom objeví něco trochu jiného.',
      'Nakonec se domluví, že se k podobnému pozorování někdy vrátí. Celý článek je fiktivní a neslouží jako zpravodajství.',
    ],
  };
  return <Article story={story} czech={czech} translated={version && 'cs' in version ? version : undefined} />;
}
