import { notFound, redirect } from 'next/navigation';
import { isPublicSlug, readCursor, ReaderHttpError } from '../lib/web/http';
import { readMobileText, type TextRequest } from '../lib/web/reader';

export type FeedSearch = Promise<{ cursor?: string | string[] }>;

export function validSlug(slug: string) {
  if (!isPublicSlug(slug)) notFound();
  return slug;
}

export async function readPage<T extends TextRequest>(request: T, search?: FeedSearch) {
  try {
    if (request.kind !== 'article' && search) {
      const { cursor } = await search;
      request = { ...request, cursor: readCursor(typeof cursor === 'string' ? [cursor] : cursor ?? []) };
    }
    return await readMobileText(request);
  } catch (error) {
    // Normally Proxy terminates with the HTTP status. If visibility changes between
    // Proxy and rendering, send the browser to the matching no-store error response.
    const status = error instanceof ReaderHttpError ? error.status : 503;
    const restartAtHome = error instanceof ReaderHttpError && error.restartAtHome;
    const path = restartAtHome || request.kind === 'home' ? '/' : `/${request.kind === 'category' ? 'kategorie' : 'clanek'}/${request.slug}`;
    // Next applies basePath to this app-relative navigation redirect.
    redirect(`/api/internal/reader-status?status=${status}&retry=${encodeURIComponent(path)}`);
  }
}
