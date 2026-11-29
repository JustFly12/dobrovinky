import Link from 'next/link';
import articles from '../fixtures/news/articles.json';
import paired from '../fixtures/article-versions/paired.json';
import { allTopics, categories } from './categories';
import styles from './feed.module.css';
import { JokeCard } from './joke-card';
import jokeFixtures from '../docs/research/joke-fixtures.json';

type Article = (typeof articles)[number];
const topicLabel = (id: string) => allTopics.find(topic => topic.id === id)?.label ?? id;

function Photo({ article, kind }: { article: Article; kind: 'lead' | 'wide' | 'thumb' | 'portrait' }) {
  return <img className={styles[kind]} src={article.image.src} alt={article.image.alt} width={article.image.width} height={article.image.height} loading={kind === 'lead' ? 'eager' : 'lazy'} />;
}

function Story({ article, variant = 'right' }: { article: Article; variant?: 'lead' | 'categoryLead' | 'right' | 'left' | 'timelineRow' | 'feature' | 'opinion' }) {
  const lead = variant === 'lead' || variant === 'categoryLead' || variant === 'feature';
  const imageFirst = variant === 'categoryLead';
  const href = `/clanek/${article.slug}`;
  const version = paired[article.slug as keyof typeof paired];
  const czech = version && 'cs' in version ? version.cs : null;
  return <article className={`${styles.story} ${styles[variant]}`} data-story data-category={article.categoryId} data-variant={variant === 'timelineRow' ? 'timeline' : variant} data-opinion={variant === 'opinion' ? '' : undefined}>
    {imageFirst && <Link href={href} tabIndex={-1} aria-hidden="true"><Photo article={article} kind="wide" /></Link>}
    {!lead && variant === 'left' && <Link href={href} tabIndex={-1} aria-hidden="true"><Photo article={article} kind="thumb" /></Link>}
    <div className={styles.storyText}>
      {variant === 'timelineRow' && <span className={styles.meta}>Ukázka</span>}
      <h2><Link href={href}>{czech?.headline ?? article.title}</Link></h2>
      <p className={styles.perex} data-perex>{czech?.perex ?? article.perex}</p>
      {variant !== 'timelineRow' && <span className={styles.meta}>{topicLabel(article.categoryId)} · ukázka</span>}
    </div>
    {!lead && variant !== 'left' && <Link href={href} tabIndex={-1} aria-hidden="true"><Photo article={article} kind={variant === 'opinion' ? 'portrait' : 'thumb'} /></Link>}
    {(variant === 'lead' || variant === 'feature') && <Link href={href} tabIndex={-1} aria-hidden="true"><Photo article={article} kind={variant === 'lead' ? 'lead' : 'wide'} /></Link>}
  </article>;
}

function SecondaryLinks({ items }: { items: Article[] }) {
  return <ul className={styles.secondary} data-section-secondary>{items.map(article => <li key={article.id}><Link href={`/kategorie/${article.categoryId}`}>Další ukázky: {topicLabel(article.categoryId)}</Link></li>)}</ul>;
}

function Credits({ items }: { items: Article[] }) {
  return <details className={styles.credits}><summary>Autoři a licence fotografií</summary><ul>{items.map(article => <li key={article.id}><a href={article.image.sourceUrl}>{article.image.credit}</a> · <a href={article.image.licenseUrl}>{article.image.license}</a></li>)}</ul></details>;
}

export function HomeFeed() {
  const first = articles.slice(0, 8), timeline = articles.slice(8, 14), sections = articles.slice(14, 34), suggested = articles.slice(34, 40), tiles = articles.slice(40);
  return <main className={styles.feed}>
    <div className={styles.strip}><h1>Dobrovinky</h1><strong>Ukázkový obsah</strong></div>
    <Story article={first[0]} variant="lead" />
    {first.slice(1, 4).map(article => <Story key={article.id} article={article} />)}
    <JokeCard joke={jokeFixtures.fixtures[0]} />
    {first.slice(4).map((article, i) => <Story key={article.id} article={article} variant={i === 3 ? 'opinion' : 'right'} />)}
    <section className={styles.timelineGroup} data-timeline><h2>Další ukázky</h2>{timeline.map(article => <Story key={article.id} article={article} variant="timelineRow" />)}</section>
    <JokeCard joke={jokeFixtures.fixtures[1]} />
    {Array.from({ length: 5 }, (_, index) => {
      const group = sections.slice(index * 4, index * 4 + 4);
      return <section className={styles.section} key={group[0].id}><h2>{['Kultura a města', 'Kultura a řemesla', 'Objevujte', 'Cesty a krajina', 'Další témata'][index]}</h2><Story article={group[0]} variant="left" /><SecondaryLinks items={group.slice(1, 3)} /><div className={styles.topicLinks} data-section-topics><Link href={`/kategorie/${group[0].categoryId}`}>{topicLabel(group[0].categoryId)}</Link> · <Link href={`/kategorie/${group[1].categoryId}`}>{topicLabel(group[1].categoryId)}</Link></div>{group.slice(1).map(article => <Story key={article.id} article={article} />)}</section>;
    })}
    <section className={styles.section}><h2>Vybraná témata</h2><Story article={tiles[0]} variant="feature" /><SecondaryLinks items={tiles.slice(1)} />{tiles.slice(1).map(article => <Story key={article.id} article={article} variant="left" />)}</section>
    <section className={`${styles.section} ${styles.suggested}`} data-suggested><h2>Mohlo by vás zajímat</h2>{suggested.map(article => <Story key={article.id} article={article} variant="left" />)}</section>
    <Credits items={articles} />
  </main>;
}

export function CategoryFeed({ slug }: { slug: string }) {
  const parent = categories.find(category => category.id === slug);
  const ids = [slug, ...(parent?.children?.map(child => child.id) ?? [])];
  const items = articles.filter(article => ids.includes(article.categoryId));
  const list = items.length > 4 ? items.slice(1, -1) : items.slice(1);
  const post = items.length > 4 ? items[items.length - 1] : null;
  return <>{items.length ? <><Story article={items[0]} variant="categoryLead" /><div data-category-list>{list.map(article => <Story key={article.id} article={article} variant="left" />)}</div>{post && <Story article={post} variant="lead" />}<Credits items={items} /></> : <p className={styles.empty}>V této rubrice zatím nejsou žádné ukázky.</p>}</>;
}
