import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { fingerprintRaster, hammingDistance, renderRendition } from '../../lib/images/raster';

describe('pure raster processing', () => {
  it('fingerprints static bytes and rejects unsupported, truncated and oversized input', async () => {
    const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: 'red' } }).png().toBuffer();
    const result = await fingerprintRaster(png);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') { expect(result.sha256).toMatch(/^[0-9a-f]{64}$/); expect(result.dHash).toMatch(/^[0-9a-f]{16}$/); }
    expect((await fingerprintRaster(Buffer.from('<svg/>'))).status).toBe('reject');
    expect((await fingerprintRaster(png.subarray(0, 20))).status).toBe('reject');
    expect((await fingerprintRaster(Buffer.alloc(12_000_001))).status).toBe('reject');
    expect(hammingDistance('0000000000000000', '00000000000000ff')).toBe(8);
    expect(() => hammingDistance('0', '0000000000000000')).toThrow();
  });
  it('honors focal points, strips metadata, respects budgets and avoids upscaling', async () => {
    const red = await sharp({ create: { width: 100, height: 100, channels: 3, background: 'red' } }).png().toBuffer();
    const blue = await sharp({ create: { width: 100, height: 100, channels: 3, background: 'blue' } }).png().toBuffer();
    const source = await sharp({ create: { width: 200, height: 100, channels: 3, background: 'black' } }).composite([{ input: red, left: 0, top: 0 }, { input: blue, left: 100, top: 0 }]).jpeg().withMetadata().toBuffer();
    const base = { role: 'test', width: 80, height: 80, maxBytes: 100_000, quality: 80 };
    for (const [x, channel] of [[0, 0], [1, 2]] as const) {
      const out = await renderRendition(source, { ...base, focalPoint: { x, y: 0.5 } });
      expect(out.status).toBe('ok');
      if (out.status !== 'ok') continue;
      const { data, info } = await sharp(out.bytes).raw().toBuffer({ resolveWithObject: true });
      expect(data[channel]).toBeGreaterThan(200);
      expect(info.width).toBe(80);
      expect((await sharp(out.bytes).metadata()).exif).toBeUndefined();
    }
    expect((await renderRendition(source, { ...base, maxBytes: 1 })).status).toBe('hold');
    expect((await renderRendition(source, { ...base, focalPoint: { x: 2, y: 0 } })).status).toBe('reject');
    const small = await renderRendition(red, { ...base, width: 500, height: 500 });
    expect(small.status).toBe('ok');
    if (small.status === 'ok') expect([small.width, small.height]).toEqual([100, 100]);
  });
});

describe('raster edge cases', () => {
  it('uses oriented dimensions and removes EXIF orientation', async () => {
    const input = await sharp({ create: { width: 30, height: 10, channels: 3, background: 'red' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const fp = await fingerprintRaster(input);
    expect(fp.status).toBe('ok');
    if (fp.status === 'ok') expect([fp.width, fp.height]).toEqual([10, 30]);
    const out = await renderRendition(input, { role: 'lead', width: 10, height: 30, quality: 80, maxBytes: 10000 });
    expect(out.status).toBe('ok');
    if (out.status === 'ok') { expect([out.width, out.height]).toEqual([10, 30]); expect((await sharp(out.bytes).metadata()).orientation).toBeUndefined(); }
  });
  it('rejects animated WebP and over-limit dimensions, and distinguishes gradients', async () => {
    const frames = Buffer.concat([Buffer.alloc(10 * 10 * 3, 32), Buffer.alloc(10 * 10 * 3, 224)]);
    const animated = await sharp(frames, { raw: { width: 10, height: 20, channels: 3, pageHeight: 10 } }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
    expect((await sharp(animated, { animated: true }).metadata()).pages).toBe(2);
    expect((await fingerprintRaster(animated)).status).toBe('reject');
    const large = await sharp({ create: { width: 6000, height: 4001, channels: 3, background: 'white' } }).png().toBuffer();
    expect((await fingerprintRaster(large)).status).toBe('reject');
    const gradient = Buffer.from(Array.from({ length: 9 * 8 }, (_, i) => (i % 9) * 28));
    const reverse = Buffer.from(Array.from(gradient, value => 224 - value));
    const a = await fingerprintRaster(await sharp(gradient, { raw: { width: 9, height: 8, channels: 1 } }).png().toBuffer());
    const b = await fingerprintRaster(await sharp(reverse, { raw: { width: 9, height: 8, channels: 1 } }).png().toBuffer());
    if (a.status !== 'ok' || b.status !== 'ok') throw new Error('gradient decode failed');
    expect(hammingDistance(a.dHash, b.dHash)).toBe(64);
    expect(hammingDistance(a.dHash, a.dHash)).toBe(0);
  });
});
