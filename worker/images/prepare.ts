import { setTimeout as sleep } from "node:timers/promises";
import type { ImageCandidate, createImageIndex } from "../../lib/images/candidates";
import { publicProvenanceUrl, publisherCandidates } from "../../lib/images/candidates";
import { ImageCandidateConflict } from "../../lib/db/publication";
import { illustrativeImageCaption, renditionRoles } from "../../lib/db/types";
import type { ExtractionInput, Fence, ImageInput, RenditionInput, RenditionRole, SourceItemState } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import { normalizeImageUrl } from "../../lib/images/reuse";
import { imageDigest, storeRenditions } from "../../lib/images/storage";
import type { ImageStorageConfig } from "../../lib/images/storage";
import { recipeVersion } from "../../lib/images/recipes";
import type { FocalPoint } from "../../lib/images/raster";
import { scopeFor } from "../../lib/ingestion/discovery";
import { createSafeFetch } from "../../lib/ingestion/fetch";
import type { Dispatch, FetchClock } from "../../lib/ingestion/fetch";
import { articleRouteFor, imageFetchScope } from "../../lib/ingestion/sources";
import type { GatewayScope } from "../../lib/ingestion/fetch";
import { decodeRaster } from "./decode";

const clockDefault: FetchClock = { now: Date.now, sleep: ms => sleep(ms) };
const label = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);

export class ImageReviewPaused extends Error {}

export interface ImageReviewRequest {
  binding: string;
  story: Pick<ExtractionInput, "id" | "extractedDigest" | "sourceUrl" | "language" | "headline" | "perex" | "paragraphs" | "captions">;
  storyId: string;
  provenance: ImageCandidate;
  original: Buffer;
  recipeVersion: string;
  crops: ReadonlyArray<{ role: RenditionRole; digest: string; width: number; height: number; bytes: Buffer }>;
}

type ImageApproval = {
  model?: string;
  usageId?: string;
  binding: string;
  version: string;
  safety: "safe";
  relevance: "relevant";
  attribution: "verified";
  depicts: "actual-subject" | "contextual-illustration";
  crops: Readonly<Record<RenditionRole, "suitable">>;
  alt: string;
  creator?: string;
};

export type ImageVerifier = (request: ImageReviewRequest, signal: AbortSignal) =>
  Promise<ImageApproval | { binding: string; decision: "hold" | "reject" } | null>;

function parseApproval(value: unknown, binding: string, indexed: boolean) {
  if (!value || typeof value !== "object" || Array.isArray(value) || "decision" in value) return null;
  const { binding: received, version, safety, relevance, attribution, depicts, crops, alt, creator } =
    value as Record<string, unknown>;
  if (received !== binding || !label(version, 128) || safety !== "safe" || relevance !== "relevant" ||
      attribution !== "verified" || (depicts !== "contextual-illustration" && (indexed || depicts !== "actual-subject")) ||
      !label(alt, 1024) || (creator !== undefined && !label(creator, 1024)) || !crops || typeof crops !== "object" ||
      Array.isArray(crops) || !renditionRoles.every(role =>
        Object.hasOwn(crops, role) && (crops as Record<string, unknown>)[role] === "suitable")) return null;
  const { model, usageId } = value as Record<string, unknown>;
  if ((model !== undefined || usageId !== undefined) && (!label(model, 128) || !label(usageId, 128))) return null;
  return { version, depicts, alt: alt.trim(), creator: creator?.trim(),
    model: typeof model === "string" ? model : undefined, usageId: typeof usageId === "string" ? usageId : undefined };

}

async function boundedReview(verify: ImageVerifier, request: ImageReviewRequest) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<null>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, 12_000);
    });
    return await Promise.race([verify(request, controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export type ImagePreparationResult =
  | { status: "held"; reason: string }
  | { status: "verified"; imageId: string; imageReviewId: string; image: ImageInput; renditions: RenditionInput[];
      illustrationCaption?: typeof illustrativeImageCaption };

export function createImageWorker(options: {
  writer: PublicationWriter;
  storage: ImageStorageConfig;
  commitImage?: PublicationWriter["commitImage"];
  index?: ReturnType<typeof createImageIndex>;
  verify?: ImageVerifier;
  clock?: FetchClock;
  // Supply the accepted gateway's dispatch and DNS adapters in offline sessions.
  network?: { dispatch: Dispatch; resolve: (host: string) => Promise<string[]> };
}) {
  const { writer, storage, verify, clock = clockDefault } = options;

  async function prepareImages(fence: Fence, item: SourceItemState, categoryId: string): Promise<ImagePreparationResult> {
    if (item.stage !== "full-passed") throw new Error("Image preparation requires a full-text pass");
    const subject = await writer.getImageSubject(fence, item);
    const hold = async (reason: string) => {
      await writer.commitStage(fence, {
        itemId: item.id, expectedStage: item.stage, expectedRevision: item.revision, inputDigest: item.inputDigest,
        result: { kind: "hold", reason },
      });
      return { status: "held", reason } as const;
    };
    if (!verify) return hold("image-review-unavailable");
    const extraction = await writer.getCurrentExtraction(item.id, item.inputDigest);
    if (!extraction) return hold("image-original-unavailable");
    const original = {
      id: extraction.id, extractedDigest: extraction.extractedDigest, sourceUrl: extraction.sourceUrl,
      language: extraction.language, headline: extraction.headline, perex: extraction.perex,
      paragraphs: extraction.paragraphs, captions: extraction.captions,
    };
    const candidates: ImageCandidate[] = [
      ...publisherCandidates(extraction, subject.sourceId),
      ...(options.index?.find(original) ?? []),
    ];
    const visited = new Set<string>();

    for (const candidate of candidates) {
      let provenance: ImageCandidate;
      const focal: FocalPoint = candidate.focalPoint ?? { x: 0.5, y: 0.5 };
      if (![focal.x, focal.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
          !label(candidate.credit, 1024) || (candidate.creator !== undefined && !label(candidate.creator, 1024)) ||
          (candidate.license !== undefined && !label(candidate.license, 1024)) ||
          (candidate.origin !== "publisher" && !label(candidate.creator, 1024))) continue;
      try {
        provenance = {
          ...candidate, credit: candidate.credit.trim(), focalPoint: focal,
          assetUrl: publicProvenanceUrl(candidate.assetUrl), sourcePageUrl: publicProvenanceUrl(candidate.sourcePageUrl),
          licenseUrl: candidate.licenseUrl ? publicProvenanceUrl(candidate.licenseUrl) : undefined,
        };
      } catch {
        continue;
      }
      const requestedUrl = provenance.assetUrl;
      const indexed = candidate.origin !== "publisher";
      const lookup = indexed ? writer.getEnabledMediaSource : writer.getEnabledDiscoverySource;
      const source = await lookup(candidate.sourceId);
      if (!source) continue;
      const route = indexed ? undefined : articleRouteFor(source, subject.publisherId, subject.canonicalUrl, subject.publisherDomain);
      if (!indexed && (!route || ("kind" in route && extraction.sourceUrl !== subject.canonicalUrl))) continue;
      const visitKey = candidate.sourceId + "\0" + normalizeImageUrl(requestedUrl);
      if (visited.has(visitKey)) continue;
      visited.add(visitKey);
      const authority = {
        item, sourceId: source.id, revision: source.revision, publisherId: subject.publisherId,
        ...(indexed ? { indexedMedia: true as const } : {}),
      };
      const authorize = async () => {
        await writer.getImageSubject(fence, item);
        if ((await lookup(source.id))?.revision !== source.revision) throw new Error("Image source changed");
      };
      const fetch = createSafeFetch({
        ...options.network, clock, journal: {
          read: writer.getIngestionOrigin,
          readRobots: writer.getLatestIngestionRobots,
          cacheRobots: (origin, text) => writer.cacheIngestionRobots(fence, origin, text),
          start: (origin, delay) => writer.beginIngestionRequest(fence, origin, delay, authority),
          finish: (origin, retryAt) => writer.finishIngestionRequest(fence, origin, retryAt),
        },
      });
      const scope: GatewayScope = route ? imageFetchScope(route, scopeFor(source), requestedUrl) : scopeFor(source);
      let body: Buffer;
      try {
        const response = await fetch(provenance.assetUrl, "raster", {
          ...scope,
          allows: url => {
            try { return publicProvenanceUrl(url.href) === url.href && (scope.allows?.(url) ?? true); } catch { return false; }
          },
        });
        body = response.body;
        provenance.assetUrl = response.url.href;
      } catch {
        continue;
      }

      const rendered = await decodeRaster(body, focal);
      if (rendered.status !== "ok") continue;
      const fingerprint = rendered.fingerprint;
      const image: ImageInput = {
        id: "image-" + fingerprint.sha256,
        origin: candidate.origin, sourceId: source.id, itemId: indexed ? undefined : item.id,
        sourcePageUrl: provenance.sourcePageUrl, assetUrl: provenance.assetUrl, normalizedUrl: normalizeImageUrl(provenance.assetUrl),
        digest: fingerprint.sha256, dHash: fingerprint.dHash, width: fingerprint.width, height: fingerprint.height,
        focalX: focal.x, focalY: focal.y, credit: provenance.credit, creator: provenance.creator,
        license: provenance.license, licenseUrl: provenance.licenseUrl,
        illustration: indexed, alt: "", family: fingerprint.dHash,
      };
      if (await writer.checkImageCandidate(fence, image, categoryId)) continue;
      const crops = rendered.renditions.map(r => ({
        role: r.role, digest: r.sha256, width: r.width, height: r.height, bytes: Buffer.from(r.bytes),
      }));
      const binding = imageDigest(JSON.stringify([
        item.id, item.inputDigest, categoryId, requestedUrl, provenance, fingerprint, recipeVersion,
        crops.map(r => [r.role, r.digest, r.width, r.height]),
      ]));
      let approval: ReturnType<typeof parseApproval>;
      try {
        const received: unknown = await boundedReview(verify, {
          binding, story: structuredClone(original), storyId: item.id, provenance: structuredClone(provenance),
          original: Buffer.from(body), recipeVersion, crops,
        });
        approval = parseApproval(received, binding, indexed);
      } catch (error) {
        if (error instanceof ImageReviewPaused) throw error;
        continue;
      }
      if (!approval) continue;

      image.alt = approval.alt;
      image.creator ??= approval.creator;
      image.illustration = approval.depicts === "contextual-illustration";
      if (await writer.checkImageAssignment(fence, image)) continue;
      const proofId = imageDigest(JSON.stringify([binding, approval.version, image.alt, image.creator ?? null, image.illustration]));
      const flags = ["image-binding=" + binding, "image-proof=" + proofId];
      try {
        const renditions = await storeRenditions(writer, fence, storage, rendered, authorize);
        const result = await (options.commitImage ?? writer.commitImage)(fence, {
          item, image, renditions, selection: { categoryId, sourceRevision: source.revision, storyAlt: approval.alt },
          review: {
            id: "image-review-" + proofId, rubricVersion: approval.version, promptVersion: recipeVersion, model: approval.model ?? "offline-image-verifier", usageId: approval.usageId,
            schemaVersion: 1, attempt: 0, stress: 0, credibility: 0, novelty: 0, interest: 0, confidence: 1,
            flags, tags: [], reasons: ["safety, relevance, attribution and five crops approved"],
            imageDecision: "pass", rawDecision: "pass", decision: "pass",
          },
        });
        return { status: "verified", image, renditions, imageId: result.imageId, imageReviewId: result.imageReviewId,
          ...(image.illustration ? { illustrationCaption: illustrativeImageCaption } : {}) };
      } catch (error) {
        if (error instanceof ImageCandidateConflict) continue;
        return hold("image-storage-or-commit-held");
      }
    }
    return hold("no-suitable-image");
  }

  return { prepareImages };
}
