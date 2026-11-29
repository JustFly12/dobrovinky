import { createHash, randomUUID } from "node:crypto";
import { appendAttemptJournal } from "../db/attempt-journal";
import type { Fence, ObjectOperation, RenditionInput } from "../db/types";
import { validateMediaDeliveryOrigin } from "../db/publication";
import type { PublicationWriter } from "../db/writer";
import { recipeVersion } from "./recipes";
import type { PreparedRaster } from "./recipes";

export function imageDigest(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Trusted adapters must use an atomic create-if-absent operation and validate the supplied checksum. */
export interface ImmutableStore {
  create(input: { key: string; data: Buffer; digest: string; signal: AbortSignal }): Promise<
    | { kind: "created"; digest: string; bytes: number }
    | { kind: "exists" }
    | { kind: "unsent" }
  >;
  read(input: { key: string; limit: number; signal: AbortSignal }): Promise<Uint8Array | null>;
}

export interface ImageStorageConfig {
  bucket: string;
  deliveryOrigin: string;
  period: string;
  journalPath: string;
  store: ImmutableStore;
}

export function mediaPhysicalKey(bucket: string, digest: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(bucket) || !/^[0-9a-f]{64}$/.test(digest)) throw new Error("Invalid media key");
  return bucket + "/" + digest + ".webp";
}

const operationTimeoutMs = 12_000;

async function bounded<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Object operation timed out"));
      }, operationTimeoutMs);
    });
    return await Promise.race([operation(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function storeRenditions(
  writer: PublicationWriter,
  fence: Fence,
  config: ImageStorageConfig,
  prepared: Extract<PreparedRaster, { status: "ok" }>,
  authorize: () => Promise<void>,
): Promise<RenditionInput[]> {
  const origin = validateMediaDeliveryOrigin(config.deliveryOrigin);
  const manifest = prepared.renditions.map(r => ({
    role: r.role, objectKey: mediaPhysicalKey(config.bucket, r.sha256),
    url: origin + "/" + r.sha256 + "/" + r.role + ".webp",
    digest: r.sha256, bytes: r.bytes.length, width: r.width, height: r.height, recipeVersion,
  }));
  const prospectiveLive = manifest.map(r => ({ key: r.objectKey, bytes: r.bytes }));
  const ensureDispatch = async (attempt: ObjectOperation): Promise<boolean> => {
    await authorize();
    const reservation = await writer.reserveObject(fence, attempt);
    if (!reservation.created) {
      if (reservation.status === "reusable") return false;
      throw new Error("Object operation was already reserved");
    }
    if (reservation.at === undefined || reservation.observationAt === undefined) throw new Error("Missing object reservation timestamp");
    try {
      appendAttemptJournal(config.journalPath, { kind: "object", at: reservation.at, attempt });
      await authorize();
      await writer.authorizeObjectDispatch(fence, attempt.id, operationTimeoutMs, reservation.observationAt);
    } catch {
      await writer.settleObject(fence, attempt.id, { kind: "unknown" });
      throw new Error("Object dispatch could not be authorized");
    }
    return true;
  };

  const verified = new Set<string>();
  for (const [index, rendition] of manifest.entries()) {
    const { bytes, digest, objectKey: key } = rendition;
    if (verified.has(key)) continue;
    const data = prepared.renditions[index].bytes;
    if (imageDigest(data) !== digest) throw new Error("Prepared rendition checksum differs");
    const put = { id: randomUUID(), period: config.period, kind: "put", key, bytes, digest, prospectiveLive } as const;
    if (!await ensureDispatch(put)) {
      verified.add(key);
      continue;
    }
    let result: Awaited<ReturnType<ImmutableStore["create"]>>;
    try {
      result = await bounded(signal => config.store.create({ key, data, digest, signal }));
      if (result.kind === "exists") {
        const get = { id: randomUUID(), period: config.period, kind: "get", key } as const;
        if (!await ensureDispatch(get)) throw new Error("Object verification was not reserved");
        try {
          const existing = await bounded(signal => config.store.read({ key, limit: bytes, signal }));
          if (!existing || existing.byteLength !== bytes || imageDigest(existing) !== digest) {
            throw new Error("Existing object differs from expected bytes");
          }
        } catch {
          await writer.settleObject(fence, get.id, { kind: "unknown" });
          throw new Error("Existing object could not be verified");
        }
        await writer.settleObject(fence, get.id, { kind: "confirmed" });
      } else if (result.kind !== "unsent" && (result.kind !== "created" || result.digest !== digest || result.bytes !== bytes)) {
        throw new Error("Object create receipt differs");
      }
    } catch {
      await writer.settleObject(fence, put.id, { kind: "unknown" });
      throw new Error("Object operation outcome is uncertain");
    }
    if (result.kind === "unsent") {
      await writer.settleObject(fence, put.id, { kind: "failed" });
      throw new Error("Object was not dispatched");
    }
    await writer.settleObject(fence, put.id, { kind: "confirmed" });
    verified.add(key);
  }
  return manifest;
}
