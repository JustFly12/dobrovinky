import { readerPath } from '../../../lib/web/paths';
import { notFound } from 'next/navigation';
import { CategoryFeed, feedIsFixture } from '../../feed';
import { MobileShell, orderedTopics } from '../../mobile-shell';
import { readPage, validSlug, type FeedSearch } from '../../reader-page';
import { CategoryHeading } from './title';
import styles from '../../page.module.css';

export const dynamic = 'force-dynamic';

export default async function CategoryPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: FeedSearch }) {
  const slug = validSlug((await params).slug);
  const page = await readPage({ kind: 'category', slug }, searchParams);
  if (page?.kind !== 'category') notFound();
  const { category, catalog, feed } = page;
  const topics = orderedTopics(catalog).slice(0, 12);
  const fixture = feedIsFixture(feed);
  return <MobileShell catalog={catalog}><main className={styles.main}>
    {fixture && <div className={styles.promo}>Ukázkový obsah</div>}
    <nav className={styles.breadcrumb} aria-label="Drobečková navigace"><a href={readerPath('/')}>Dobrovinky</a> › {category.label}</nav>
    <CategoryHeading label={category.label} />
    {fixture && <p className={styles.notice}>Ukázkové články</p>}
    <section className={styles.topics}><h2>Prozkoumejte témata</h2><div>{topics.map(item => <a key={item.id} href={readerPath(`/kategorie/${item.slug}`)}>{item.label}</a>)}</div></section>
    <CategoryFeed page={feed} catalog={catalog} slug={slug} />
  </main></MobileShell>;
}
