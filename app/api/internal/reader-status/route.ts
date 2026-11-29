import { readerFailure } from '../../../../lib/web/http';

export function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const status = Number(search.get('status'));
  return readerFailure(status === 400 || status === 409 ? status : 503, search.get('retry') ?? '/', request.method);
}
