import { NextRequest, NextResponse } from 'next/server';

const headers = { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'no-store' };
export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname !== '/' && request.nextUrl.pathname.endsWith('/')) {
    const url = new URL(request.url);
    url.pathname = url.pathname.replace(/\/+$/, '');
    const response = NextResponse.redirect(url, 308);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  }
  if (request.nextUrl.pathname === '/robots.txt') return new NextResponse('User-agent: *\nDisallow: /\n', { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
  return NextResponse.next({ headers });
}
