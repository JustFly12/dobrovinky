import Link from 'next/link';
import { notFound } from 'next/navigation';
import { allTopics } from '../../categories';
import { CategoryFeed } from '../../feed';
import { CategoryHeading } from './title';
import styles from '../../page.module.css';

export function generateStaticParams() { return allTopics.map(topic => ({ slug: topic.id })); }
export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const topic = allTopics.find(item => item.id === slug);
  if (!topic) notFound();
  return <main className={styles.main}>
    <div className={styles.promo}>Ukázkový obsah</div>
    <nav className={styles.breadcrumb} aria-label="Drobečková navigace"><Link href="/">Dobrovinky</Link> › {topic.label}</nav>
    <CategoryHeading label={topic.label} />
    <p className={styles.notice}>Ukázkové články</p>
    <section className={styles.topics}><h2>Prozkoumejte témata</h2><div>{allTopics.slice(0, 12).map(item => <Link key={item.id} href={`/kategorie/${item.id}`}>{item.label}</Link>)}</div></section>
    <CategoryFeed slug={slug} />
  </main>;
}
