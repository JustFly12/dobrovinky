import type { ReactNode } from 'react';
import type { PublicCategory } from '../lib/db/types';
import { allTopics } from './categories';
import { Footer, Header } from './shell';

const knownOrder = new Map(allTopics.map(({ id }, index) => [id, index]));

export function orderedTopics(catalog: PublicCategory[]) {
  const position = (slug: string) => knownOrder.get(slug) ?? knownOrder.size;
  return [...catalog].sort((a, b) => position(a.slug) - position(b.slug) || a.label.localeCompare(b.label, 'cs'));
}

export function MobileShell({ catalog, children }: { catalog: PublicCategory[]; children: ReactNode }) {
  const topics = orderedTopics(catalog);
  const nodes = new Map(topics.map(topic => [topic.id, { ...topic, children: [] as NavTopic[] }]));
  type NavTopic = PublicCategory & { children: NavTopic[] };
  const roots: NavTopic[] = [];
  for (const topic of nodes.values()) {
    const parent = topic.parentId && nodes.get(topic.parentId);
    if (parent) parent.children.push(topic);
    else roots.push(topic);
  }
  return <><Header categories={roots} />{children}<Footer allTopics={topics} /></>;
}
