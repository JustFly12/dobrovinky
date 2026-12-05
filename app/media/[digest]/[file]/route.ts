import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { readBrokerMedia } from '../../../../lib/db/read-broker-client';
import { renditionByteCaps, type RenditionRole } from '../../../../lib/db/types';
import { brokerMedia, localMedia } from '../../../../lib/web/config';
import { textHeaders } from '../../../../lib/web/http';
import { mediaPath } from '../../../../lib/web/media';

function imageHeaders(digest: string) {
  return {
    'Content-Type': 'image/webp', 'ETag': `"${digest}"`, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=31536000, immutable', 'X-Robots-Tag': textHeaders['X-Robots-Tag'],
  };
}

async function serve(request: Request, { params }: { params: Promise<{ digest: string; file: string }> }) {
  const { digest, file } = await params;
  const match = mediaPath.exec(`/${digest}/${file}`);
  const absent = () => new Response(null, { status: 404, headers: textHeaders });
  const url = new URL(request.url);
  // Next checks and strips the build basePath before invoking this route handler.
  if (!match || url.pathname !== '/media' + match[0] || url.href !== url.origin + url.pathname ||
    (request.method !== 'GET' && request.method !== 'HEAD')) return absent();
  const role = match[2] as RenditionRole;
  try {
    const broker = brokerMedia();
    if (broker) {
      const object = await readBrokerMedia(broker.socketPath, { digest, role, method: request.method });
      if (!object) return absent();
      return new Response(object.body ?? null, { headers: { ...imageHeaders(digest), 'Content-Length': String(object.bytes) } });
    }
  } catch {
    return new Response(null, { status: 503, headers: textHeaders });
  }
  const config = localMedia();
  if (!config) return absent();
  const cap = renditionByteCaps[role];
  try {
    const handle = await open(join(config.directory, digest + '.webp'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size < 16 || stat.size > cap) return absent();
      const buffer = new Uint8Array(stat.size + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const bytes = buffer.subarray(0, bytesRead);
      if (bytesRead !== stat.size || createHash('sha256').update(bytes).digest('hex') !== digest ||
        Buffer.from(bytes.subarray(0, 4)).toString() !== 'RIFF' || Buffer.from(bytes.subarray(8, 12)).toString() !== 'WEBP') return absent();
      return new Response(request.method === 'HEAD' ? null : bytes, { headers: imageHeaders(digest) });
    } finally { await handle.close(); }
  } catch { return absent(); }
}

export const GET = serve;
export const HEAD = serve;
