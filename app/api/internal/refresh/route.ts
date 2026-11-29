import { revalidatePath, revalidateTag } from 'next/cache';
import { openWebReader } from '../../../../lib/db/web-reader';
import { verifyRefreshRequest, RefreshRequestError } from '../../../../lib/feed/refresh';
import { webClock, webRefreshKey } from '../../../../lib/web/config';
import { isPublicSlug, textHeaders } from '../../../../lib/web/http';
import { expireTextCache } from '../../../../lib/web/reader';

const reply = (status: number) => new Response(null, { status, headers: textHeaders });

export async function POST(request: Request) {
  let reader: ReturnType<typeof openWebReader> | undefined;
  try {
    const refreshKey = webRefreshKey();
    if (!refreshKey) return reply(503);
    const envelope = await verifyRefreshRequest(request, refreshKey, webClock());
    reader = openWebReader();
    const change = await reader.getChange(envelope.eventId);
    if (!change || change.incarnation !== envelope.incarnation || change.revision !== envelope.revision) return reply(409);

    revalidateTag('dobrovinky:feed', { expire: 0 });
    revalidatePath('/');
    if (change.kind !== 'jokes') revalidatePath('/kategorie/[slug]', 'page');
    if (change.kind === 'categories' || change.kind === 'restore') revalidateTag('dobrovinky:categories', { expire: 0 });
    if (change.kind === 'withdraw' || change.kind === 'release') {
      revalidateTag('dobrovinky:article', { expire: 0 });
      for (const slug of change.slugs.slice(0, 1)) {
        if (isPublicSlug(slug)) revalidatePath(`/clanek/${slug}`);
      }
    } else if (change.kind === 'publisher-off' || change.kind === 'source-off' || change.kind === 'restore' || change.kind === 'categories') {
      revalidateTag('dobrovinky:article', { expire: 0 });
      revalidatePath('/clanek/[slug]', 'page');
    }
    expireTextCache();
    return reply(204);
  } catch (error) {
    return reply(error instanceof RefreshRequestError ? error.status : 503);
  } finally { reader?.close(); }
}
