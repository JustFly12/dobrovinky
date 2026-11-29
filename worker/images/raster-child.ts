import sharp from "sharp";
import { renderMobileRaster } from "../../lib/images/recipes";
import type { FocalPoint } from "../../lib/images/raster";

sharp.cache(false);
sharp.concurrency(1);
process.once("message", async (input: { bytes: Buffer; focalPoint: FocalPoint }) => {
  try {
    const result = await renderMobileRaster(input.bytes, input.focalPoint);
    process.send?.(result, () => process.disconnect?.());
  } catch {
    process.disconnect?.();
    process.exitCode = 1;
  }
});
