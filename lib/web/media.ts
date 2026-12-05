import 'server-only';
import { illustrativeImageCaption, renditionRoles, type PublicImage, type RenditionRole } from '../db/types';
import { brokerMedia, localMedia } from './config';
import { readerPath } from './paths';

const roles = renditionRoles.join('|');
export const mediaPath = new RegExp(`^/([0-9a-f]{64})/(${roles})\\.webp$`);
const demoImagePath = /^\/demo-images\/demo-\d+\.webp$/;

export function renderedImage(image: PublicImage, role: RenditionRole) {
  const rendition = image.renditions.find(candidate => candidate.role === role);
  if (!rendition) return null;
  const path = `/${rendition.digest}/${rendition.role}.webp`;
  const broker = brokerMedia();
  if (broker && (!mediaPath.test(path) || rendition.url !== broker.base + path)) return null;
  const local = broker ? null : localMedia();
  const src = local && mediaPath.test(path) && rendition.url === local.origin + path
    ? readerPath(`/media${path}`)
    : demoImagePath.test(rendition.url) ? readerPath(rendition.url) : rendition.url;
  return { src, width: rendition.width, height: rendition.height, alt: image.alt };
}

export function isVisualImage(image: PublicImage) {
  return image.id.startsWith('g2-fixture:') && image.renditions.every(({ url }) => demoImagePath.test(url));
}

export function illustrationLabel(image: PublicImage) {
  return image.illustration ? image.illustrationCaption ?? illustrativeImageCaption : undefined;
}
