import { Fragment } from 'react';
import { readerPath } from '../lib/web/paths';
import type { PublicCard, PublicCategory, RenditionRole } from '../lib/db/types';
import type { FeedPage } from '../lib/feed/assemble';
import { illustrationLabel, isVisualImage, renderedImage } from '../lib/web/media';
import styles from './feed.module.css';
import { JokeCard } from './joke-card';

type Kind = 'lead' | 'wide' | 'thumb' | 'portrait';
type Variant = 'lead' | 'categoryLead' | 'right' | 'left' | 'timelineRow' | 'feature' | 'opinion';
type Topics = ReadonlyMap<string, PublicCategory>;
const roles: Record<Kind, RenditionRole> = { lead: 'card-wide', wide: 'small-wide', thumb: 'thumb', portrait: 'portrait' };
const date = new Intl.DateTimeFormat('cs', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' });
const cards = (page: FeedPage) => [...page.featured, ...page.timeline];
export const feedIsFixture = (page: FeedPage) => {
  const items = cards(page);
  return items.length > 0 && items.every(article => isVisualImage(article.image));
};

function Photo({ image, kind, href, descriptionId }: {
  image: NonNullable<ReturnType<typeof renderedImage>>; kind: Kind; href: string; descriptionId?: string;
}) {
  // The headline is the keyboard stop. The photo stays available to assistive technology.
  return <a href={href} tabIndex={-1}>
    {/* The dimensions and rendition come from the published manifest. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className={styles[kind]} {...image} alt={image.alt} aria-describedby={descriptionId} loading={kind === 'lead' ? 'eager' : 'lazy'} />
  </a>;
}

function Story({ article, topic, variant = 'right' }: { article: PublicCard; topic?: PublicCategory; variant?: Variant }) {
  const imageFirst = variant === 'categoryLead' || variant === 'left';
  const kind = variant === 'categoryLead' || variant === 'feature' ? 'wide' : variant === 'opinion' ? 'portrait' : variant === 'lead' ? 'lead' : 'thumb';
  const href = readerPath(`/clanek/${article.slug}`);
  const image = renderedImage(article.image, roles[kind]);
  const illustration = image ? illustrationLabel(article.image) : undefined;
  const descriptionId = illustration ? `photo-type-${article.slug}` : undefined;
  const photo = image && <Photo image={image} kind={kind} href={href} descriptionId={descriptionId} />;
  const fixture = isVisualImage(article.image);
  const label = topic?.label;
  const timeline = variant === 'timelineRow';
  const hasMetadata = timeline || label || fixture;
  const metadata = (hasMetadata || illustration) && <span className={styles.meta}>
    {timeline
      ? fixture ? 'Ukázka' : <time dateTime={new Date(article.releasedAt).toISOString()}>{date.format(article.releasedAt)}</time>
      : <>{label}{fixture && `${label ? ' · ' : ''}ukázka`}</>}
    {illustration && <>{hasMetadata && ' · '}<span id={descriptionId} className={styles.illustration}>{illustration}</span></>}
  </span>;
  return <article className={`${styles.story} ${styles[variant]}`} data-story data-category={topic?.slug ?? article.categoryId} data-variant={timeline ? 'timeline' : variant} data-opinion={variant === 'opinion' ? '' : undefined}>
    {imageFirst && photo}
    <div className={styles.storyText}>
      {timeline && metadata}
      <h2><a href={href}>{article.headline}</a></h2>
      <p className={styles.perex} data-perex>{article.perex}</p>
      {!timeline && metadata}
    </div>
    {!imageFirst && photo}
  </article>;
}

function SecondaryLinks({ items, topics, fixture }: { items: PublicCard[]; topics: Topics; fixture: boolean }) {
  const links = items.flatMap(article => {
    const topic = topics.get(article.categoryId);
    return topic ? [{ key: article.id, topic }] : [];
  });
  const displayed = fixture ? links : [...new Map(links.map(link => [link.topic.id, link])).values()];
  if (!displayed.length) return null;
  return <ul className={styles.secondary} data-section-secondary>{displayed.map(({ key, topic }) => <li key={key}><a href={readerPath(`/kategorie/${topic.slug}`)}>{fixture ? 'Další ukázky: ' : 'Další články: '}{topic.label}</a></li>)}</ul>;
}

function Credits({ items }: { items: PublicCard[] }) {
  if (!items.length) return null;
  return <details className={styles.credits}><summary>Autoři a licence fotografií</summary><ul>{items.map(({ id, image }) => {
    const illustration = illustrationLabel(image);
    return <li key={id}>
      <a href={image.sourcePageUrl}>{image.credit}</a>{image.license && <> · {image.licenseUrl ? <a href={image.licenseUrl}>{image.license}</a> : image.license}</>}
      {illustration && <> · <span>{illustration}</span></>}
    </li>;
  })}</ul></details>;
}

function Continuation({ page, path }: { page: FeedPage; path: string }) {
  if (!page.nextCursor) return null;
  return <a className={styles.continuation} rel="next" href={readerPath(`${path}?cursor=${encodeURIComponent(page.nextCursor)}`)}>Další články</a>;
}

export function HomeFeed({ page, catalog }: { page: FeedPage; catalog: PublicCategory[] }) {
  const items = cards(page);
  const fixture = feedIsFixture(page);
  const topics = new Map(catalog.map(topic => [topic.id, topic]));
  const jokes = new Map(page.jokes.map(slot => [slot.afterStory, slot.joke]));
  const offset = page.storiesBefore;
  const segment = (start: number, end = Infinity) => items.slice(Math.max(0, start - offset), Math.max(0, end - offset));
  function story(article: PublicCard, index: number, variant?: Variant) {
    return <Fragment key={article.id}>
      <Story article={article} topic={topics.get(article.categoryId)} variant={variant} />
      {jokes.has(index + 1) && <JokeCard joke={jokes.get(index + 1)} />}
    </Fragment>;
  }
  const at = (article: PublicCard) => offset + items.indexOf(article);
  const first = segment(0, 8), timeline = segment(8, 14), tiles = segment(34, 37), suggested = segment(37, 43), older = segment(43);
  return <main className={styles.feed}>
    <h1 className={styles.srOnly}>Dobrovinky</h1>
    {fixture && <p className={styles.fixtureNotice}>Ukázkový obsah</p>}
    {!items.length && !page.nextCursor && <p className={styles.empty}>Zatím tu nejsou žádné články.</p>}
    {first.map(article => story(article, at(article), at(article) === 0 ? 'lead' : at(article) === 7 ? 'opinion' : 'right'))}
    {timeline.length > 0 && <section className={styles.timelineGroup} data-timeline><h2>{fixture ? 'Další ukázky' : 'Další zprávy'}</h2>{timeline.map(article => {
      // The second slot belongs after the entire timeline section.
      const index = at(article);
      return index === 13 ? <Story key={article.id} article={article} topic={topics.get(article.categoryId)} variant="timelineRow" /> : story(article, index, 'timelineRow');
    })}</section>}
    {jokes.has(14) && <JokeCard joke={jokes.get(14)} />}
    {['Kultura a města', 'Kultura a řemesla', 'Objevujte', 'Cesty a krajina', 'Další témata'].map((label, index) => {
      const start = 14 + index * 4;
      const group = segment(start, start + 4);
      if (!group.length) return null;
      const [first, ...rest] = group;
      const firstTopic = topics.get(first.categoryId);
      const links = fixture ? group.slice(0, 2).flatMap(article => topics.get(article.categoryId) ?? []) : firstTopic ? [firstTopic] : [];
      const secondary = fixture ? rest.slice(0, 2) : rest.filter(article => article.categoryId !== first.categoryId);
      const sameTopic = group.every(article => article.categoryId === first.categoryId);
      return <section className={styles.section} key={first.id}>
        <h2>{fixture ? label : (sameTopic && firstTopic?.label) || 'Další témata'}</h2>
        {story(first, at(first), 'left')}
        <SecondaryLinks items={secondary} topics={topics} fixture={fixture} />
        {links.length > 0 && <div className={styles.topicLinks} data-section-topics>{links.map((topic, i) => <Fragment key={`${topic.id}-${i}`}>{i > 0 && ' · '}<a href={readerPath(`/kategorie/${topic.slug}`)}>{topic.label}</a></Fragment>)}</div>}
        {rest.map(article => story(article, at(article)))}
      </section>;
    })}
    {tiles.length > 0 && <section className={styles.section}><h2>Vybraná témata</h2>{story(tiles[0], at(tiles[0]), 'feature')}
      <SecondaryLinks items={tiles.slice(1)} topics={topics} fixture={fixture} />{tiles.slice(1).map(article => story(article, at(article), 'left'))}</section>}
    {suggested.length > 0 && <section className={`${styles.section} ${styles.suggested}`} data-suggested><h2>Mohlo by vás zajímat</h2>{suggested.map(article => story(article, at(article), 'left'))}</section>}
    {older.map(article => story(article, at(article), 'left'))}
    <Continuation page={page} path="/" />
    <Credits items={items} />
  </main>;
}

export function CategoryFeed({ page, catalog, slug }: { page: FeedPage; catalog: PublicCategory[]; slug: string }) {
  const items = cards(page);
  const topics = new Map(catalog.map(topic => [topic.id, topic]));
  const [lead, ...rest] = items;
  const post = items.length > 4 && page.storiesBefore === 0 ? rest.pop() : undefined;
  return <>
    {!lead && !page.nextCursor && <p className={styles.empty}>V této rubrice zatím nejsou žádné články.</p>}
    {lead && <Story article={lead} topic={topics.get(lead.categoryId)} variant={page.storiesBefore === 0 ? 'categoryLead' : 'left'} />}
    {rest.length > 0 && <div data-category-list>{rest.map(article => <Story key={article.id} article={article} topic={topics.get(article.categoryId)} variant="left" />)}</div>}
    {post && <Story article={post} topic={topics.get(post.categoryId)} variant="lead" />}
    <Continuation page={page} path={`/kategorie/${slug}`} />
    <Credits items={items} />
  </>;
}
