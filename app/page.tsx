import { notFound } from 'next/navigation';
import { HomeFeed } from './feed';
import { MobileShell } from './mobile-shell';
import { readPage, type FeedSearch } from './reader-page';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: FeedSearch }) {
  const page = await readPage({ kind: 'home' }, searchParams);
  if (page?.kind !== 'home') notFound();
  return <MobileShell catalog={page.catalog}><HomeFeed page={page.feed} catalog={page.catalog} /></MobileShell>;
}
