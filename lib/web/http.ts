import { readerPath } from './paths';

export const textHeaders = {
  'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

export function isPublicSlug(slug: string) {
  return slug.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

export class ReaderHttpError extends Error {
  constructor(readonly status: 400 | 409 | 503, readonly restartAtHome = false) { super(`Reader HTTP ${status}`); }
}

export function readCursor(values: string[]) {
  if (values.length > 1 || values[0] === '') throw new ReaderHttpError(400);
  return values.length ? values[0] : undefined;
}

export function readerFailure(status: ReaderHttpError['status'], restart: string, method: string) {
  const title = status === 503 ? 'Obsah je dočasně nedostupný' : status === 409 ? 'Stránkování vypršelo' : 'Neplatný odkaz na další články';
  const path = restart.length <= 140 && /^\/(?:kategorie|clanek)\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(restart) ? restart : '/';
  const action = status === 503 ? 'Zkusit znovu' : 'Zobrazit nejnovější články';
  const html = `<!doctype html><html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><main><h1>${title}</h1><p><a href="${readerPath(path)}">${action}</a></p></main></html>`;
  const headers = new Headers({ ...textHeaders, 'Content-Type': 'text/html; charset=utf-8' });
  if (status === 503) headers.set('Retry-After', '30');
  return new Response(method === 'HEAD' ? null : html, { status, headers });
}
