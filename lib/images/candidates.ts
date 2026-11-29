import type { ExtractionInput, ImageInput } from "../db/types";
import { httpsUrl } from "../ingestion/network-policy";
import type { FocalPoint } from "./raster";

export interface ImageCandidate {
  origin: ImageInput["origin"];
  sourceId: string;
  sourcePageUrl: string;
  assetUrl: string;
  credit: string;
  creator?: string;
  license?: string;
  licenseUrl?: string;
  alt?: string;
  focalPoint?: FocalPoint;
}

export interface IndexedImage extends ImageCandidate {
  origin: "commons" | "stock";
  tags: readonly string[];
}

type Story = Pick<ExtractionInput, "headline" | "perex">;
const tokens = (text: string) => text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];

export function createImageIndex(entries: readonly IndexedImage[]) {
  const tags = new Map<string, Set<IndexedImage>>();
  for (const entry of entries) {
    const record = structuredClone(entry);
    for (const tag of new Set(record.tags.flatMap(tokens))) {
      const matches = tags.get(tag) ?? new Set<IndexedImage>();
      matches.add(record);
      tags.set(tag, matches);
    }
  }
  return {
    find(story: Story): IndexedImage[] {
      const scores = new Map<IndexedImage, number>();
      for (const word of new Set(tokens(story.headline + " " + story.perex))) {
        for (const record of tags.get(word) ?? []) scores.set(record, (scores.get(record) ?? 0) + 1);
      }
      const ranked = [...scores].sort(([a, aScore], [b, bScore]) =>
        bScore - aScore || (a.assetUrl < b.assetUrl ? -1 : Number(a.assetUrl > b.assetUrl)));
      const stock = ranked.filter(([entry]) => entry.origin === "stock").slice(0, 2);
      const commons = ranked.filter(([entry]) => entry.origin === "commons").slice(0, 8 - stock.length);
      return [...commons, ...stock].map(([entry]) => structuredClone(entry));
    },
  };
}

export function publisherCandidates(original: Pick<ExtractionInput, "sourceUrl" | "figures">, sourceId: string): ImageCandidate[] {
  const images = original.figures?.filter(figure => figure.url) ?? [];
  const firstContent = images.find(figure => !figure.lead);
  return [...images.filter(figure => figure.lead), ...(firstContent ? [firstContent] : [])]
    .filter(figure => figure.credit?.trim())
    .slice(0, 4).map(figure => ({
      origin: "publisher",
      sourceId, sourcePageUrl: original.sourceUrl, assetUrl: figure.url!, credit: figure.credit!, alt: figure.alt,
    }));
}

export function publicProvenanceUrl(input: string): string {
  const url = httpsUrl(input);
  if ([...url.searchParams.keys()].some(key =>
    /^(?:x-amz-.*|x-goog-.*|sig(?:nature)?|token|access_token|authorization|credential|key-pair-id|policy|expires|awsaccesskeyid|x-id)$/i.test(key))) {
    throw new Error("Signed image sources are unavailable");
  }
  return url.href;
}
