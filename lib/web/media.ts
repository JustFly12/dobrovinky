import 'server-only';
import { illustrativeImageCaption, renditionRoles, type PublicImage, type RenditionRole } from '../db/types';
import { localMedia } from './config';

const roles = renditionRoles.join('|');
export const mediaPath = new RegExp(`^/([0-9a-f]{64})/(${roles})\\.webp$`);

export function renderedImage(image: PublicImage, role: RenditionRole) {
  const rendition = image.renditions.find(candidate => candidate.role === role);
  if (!rendition) return null;
  const local = localMedia();
  const path = `/${rendition.digest}/${rendition.role}.webp`;
  const src = local && mediaPath.test(path) && rendition.url === local.origin + path ? '/media' + path : rendition.url;
  return { src, width: rendition.width, height: rendition.height, alt: image.alt };
}

export function isVisualImage(image: PublicImage) {
  return image.id.startsWith('g2-fixture:') && image.renditions.every(({ url }) => /^\/demo-images\/demo-\d+\.webp$/.test(url));
}

export function illustrationLabel(image: PublicImage) {
  return image.illustration ? image.illustrationCaption ?? illustrativeImageCaption : undefined;
}
