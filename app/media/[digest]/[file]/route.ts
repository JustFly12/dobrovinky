import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { renditionByteCaps, type RenditionRole } from '../../../../lib/db/types';
import { localMedia } from '../../../../lib/web/config';
import { textHeaders } from '../../../../lib/web/http';
import { mediaPath } from '../../../../lib/web/media';

async function serve(request: Request, { params }: { params: Promise<{ digest: string; file: string }> }) {
  const { digest, file } = await params;
  const match = mediaPath.exec(`/${digest}/${file}`);
  const config = localMedia();
  const absent = () => new Response(null, { status: 404, headers: textHeaders });
  if (!config || !match || new URL(request.url).search) return absent();
  const cap = renditionByteCaps[match[2] as RenditionRole];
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
      return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
        'Content-Type': 'image/webp', 'ETag': `"${digest}"`, 'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable', 'X-Robots-Tag': textHeaders['X-Robots-Tag'],
      } });
    } finally { await handle.close(); }
  } catch { return absent(); }
}

export const GET = serve;
export const HEAD = serve;
