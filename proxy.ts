import { NextRequest, NextResponse } from 'next/server';
import { isPublicSlug, readCursor, readerFailure, ReaderHttpError, textHeaders } from './lib/web/http';
import { readerBasePath, readerPath } from './lib/web/paths';
import { preflightText, type TextRequest } from './lib/web/reader';

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const url = new URL(request.url);
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (readerBasePath && normalized === '/api/internal/refresh') {
    return new NextResponse(null, { status: 404, headers: textHeaders });
  }
  if ((readerBasePath && url.pathname === readerBasePath) || normalized !== pathname) {
    url.pathname = readerPath(normalized);
    const response = NextResponse.redirect(url, 308);
    for (const [name, value] of Object.entries(textHeaders)) response.headers.set(name, value);
    return response;
  }
  if (pathname === '/robots.txt') return new NextResponse('User-agent: *\nDisallow: /\n', { headers: { ...textHeaders, 'Content-Type': 'text/plain; charset=utf-8' } });
  const match = /^\/(kategorie|clanek)\/([^/]+)$/.exec(pathname);
  const isText = pathname === '/' || match || pathname.startsWith('/api/internal/');
  if (request.method === 'GET' || request.method === 'HEAD') {
    try {
      let route: TextRequest | undefined;
      if (pathname === '/') route = { kind: 'home', cursor: readCursor(searchParams.getAll('cursor')) };
      if (match) {
        const slug = decodeURIComponent(match[2]);
        if (isPublicSlug(slug)) route = match[1] === 'clanek' ? { kind: 'article', slug } :
          { kind: 'category', slug, cursor: readCursor(searchParams.getAll('cursor')) };
      }
      if (route) await preflightText(route);
    } catch (error) {
      const status = error instanceof ReaderHttpError ? error.status : error instanceof URIError ? 400 : 503;
      return readerFailure(status, error instanceof ReaderHttpError && error.restartAtHome ? '/' : pathname, request.method);
    }
  }
  return NextResponse.next({ headers: isText ? textHeaders : { 'X-Robots-Tag': textHeaders['X-Robots-Tag'] } });
}
