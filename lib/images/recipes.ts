import { renditionByteCaps, renditionRoles } from "../db/types";
import type { RenditionRole } from "../db/types";
import { fingerprintRaster, renderRendition } from "./raster";
import type { FocalPoint, Fingerprint, Rendition } from "./raster";

export const recipeVersion = "mobile-webp/1";
const dimensions: Record<RenditionRole, readonly [number, number]> = {
  thumb: [192, 128],
  portrait: [192, 192],
  "small-wide": [480, 270],
  "card-wide": [768, 512],
  "article-lead": [864, 486],
};

export type PreparedRaster =
  | { status: "ok"; fingerprint: Fingerprint; renditions: Array<Rendition & { role: RenditionRole }> }
  | { status: "hold" | "reject"; reason: string };

export async function renderMobileRaster(input: Buffer, focalPoint: FocalPoint): Promise<PreparedRaster> {
  const fingerprint = await fingerprintRaster(input);
  if (fingerprint.status !== "ok") return fingerprint;
  const renditions: Array<Rendition & { role: RenditionRole }> = [];
  for (const role of renditionRoles) {
    const [width, height] = dimensions[role];
    const options = { role, width, height, maxBytes: renditionByteCaps[role], focalPoint };
    const preferred = await renderRendition(input, { ...options, quality: 82 });
    const result = preferred.status === "hold"
      ? await renderRendition(input, { ...options, quality: 72 })
      : preferred;
    if (result.status !== "ok") return result;
    if (result.width !== width || result.height !== height) return { status: "hold", reason: "image-crop-too-small" };
    renditions.push({ ...result, role });
  }
  return { status: "ok", fingerprint, renditions };
}
