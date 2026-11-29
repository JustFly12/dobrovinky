import { createHash } from 'node:crypto';
import sharp from 'sharp';

const MAX_BYTES = 12_000_000;
const MAX_PIXELS = 24_000_000;
type Failure = { status: 'reject' | 'hold'; reason: string };
export type FocalPoint = { x: number; y: number };
export type RenditionRecipe = { role: string; width: number; height: number; maxBytes: number; quality: number; focalPoint?: FocalPoint };
export type Fingerprint = { status: 'ok'; sha256: string; dHash: string; width: number; height: number };
export type Rendition = { status: 'ok'; role: string; width: number; height: number; mime: 'image/webp'; bytes: Buffer; sha256: string };
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const reject = (reason: string): Failure => ({ status: 'reject', reason });

function sniff(bytes: Buffer): 'jpeg' | 'png' | 'webp' | undefined {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
}

function animatedPng(bytes: Buffer) {
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) throw new Error("Invalid PNG chunk");
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if (type === "acTL" || type === "fcTL" || type === "fdAT") return true;
    if (type === "IEND") return false;
    offset = end;
  }
  throw new Error("Unterminated PNG");
}

async function inspect(bytes: Buffer) {
  const format = sniff(bytes);
  if (!format || bytes.length > MAX_BYTES || (format === 'png' && animatedPng(bytes))) throw new Error('unsupported format or input size');
  const metadata = await sharp(bytes, { failOn: 'warning', limitInputPixels: MAX_PIXELS, animated: true }).metadata();
  if (metadata.format !== format || !metadata.width || !metadata.height || (metadata.pages ?? 1) !== 1 || metadata.width * metadata.height > MAX_PIXELS) throw new Error('invalid dimensions or animation');
  const swap = (metadata.orientation ?? 1) >= 5 && (metadata.orientation ?? 1) <= 8;
  return { width: swap ? metadata.height : metadata.width, height: swap ? metadata.width : metadata.height };
}

export async function fingerprintRaster(bytes: Buffer): Promise<Fingerprint | Failure> {
  try {
    const dimensions = await inspect(bytes);
    const pixels = await sharp(bytes, { failOn: 'warning', limitInputPixels: MAX_PIXELS }).autoOrient().flatten({ background: '#fff' }).resize(9, 8, { fit: 'fill' }).greyscale().raw().toBuffer();
    let hash = 0n;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) hash = (hash << 1n) | (pixels[y * 9 + x] > pixels[y * 9 + x + 1] ? 1n : 0n);
    return { status: 'ok', sha256: sha256(bytes), dHash: hash.toString(16).padStart(16, '0'), ...dimensions };
  } catch { return reject('invalid, unsupported, animated or oversized raster'); }
}

export { hammingDistance } from "./reuse";

export async function renderRendition(bytes: Buffer, recipe: RenditionRecipe): Promise<Rendition | Failure> {
  if (!recipe || typeof recipe !== 'object' || (recipe.focalPoint != null && typeof recipe.focalPoint !== 'object') || recipe.focalPoint === null) return reject('invalid rendition recipe');
  const { role, width, height, maxBytes, quality, focalPoint = { x: 0.5, y: 0.5 } } = recipe;
  if (typeof role !== 'string' || !role.trim() || ![width, height, maxBytes, quality].every(Number.isSafeInteger) || width < 1 || height < 1 || width * height > MAX_PIXELS || maxBytes < 1 || quality < 1 || quality > 100 || !Number.isFinite(focalPoint.x) || !Number.isFinite(focalPoint.y) || focalPoint.x < 0 || focalPoint.x > 1 || focalPoint.y < 0 || focalPoint.y > 1) return reject('invalid rendition recipe');
  try {
    const source = await inspect(bytes);
    // Crop in oriented source coordinates, then scale down only. Clamp the crop
    // around the requested focal point so that the point remains inside it.
    const cropWidth = Math.max(1, Math.min(source.width, Math.floor(source.height * width / height)));
    const cropHeight = Math.max(1, Math.min(source.height, Math.floor(source.width * height / width)));
    const left = Math.round(Math.max(0, Math.min(source.width - cropWidth, focalPoint.x * (source.width - 1) - cropWidth / 2)));
    const top = Math.round(Math.max(0, Math.min(source.height - cropHeight, focalPoint.y * (source.height - 1) - cropHeight / 2)));
    const targetWidth = Math.min(cropWidth, width);
    const targetHeight = Math.min(cropHeight, height);
    // Sharp applies extract before auto-orientation; materialize oriented pixels first.
    const oriented = await sharp(bytes, { failOn: 'warning', limitInputPixels: MAX_PIXELS }).autoOrient().flatten({ background: '#fff' }).png().toBuffer();
    const { data, info } = await sharp(oriented, { failOn: 'warning', limitInputPixels: MAX_PIXELS }).extract({ left, top, width: cropWidth, height: cropHeight }).resize(targetWidth, targetHeight, { fit: 'fill', withoutEnlargement: true }).webp({ quality }).toBuffer({ resolveWithObject: true });
    if (data.length > maxBytes) return { status: 'hold', reason: 'encoded rendition exceeds byte budget at requested quality' };
    return { status: 'ok', role, width: info.width, height: info.height, mime: 'image/webp', bytes: data, sha256: sha256(data) };
  } catch { return reject('invalid, unsupported, animated or oversized raster'); }
}
