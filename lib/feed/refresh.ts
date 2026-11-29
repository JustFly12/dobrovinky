import { createHmac, timingSafeEqual } from "node:crypto";

export const refreshPath = "/api/internal/refresh";
export const refreshTimestampHeader = "x-dobrovinky-timestamp";
export const refreshSignatureHeader = "x-dobrovinky-signature";
const maxBody = 1024;
const maxSkew = 300_000;
const incarnationPattern = /^[0-9a-f]{32}$/;
const eventPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface RefreshEnvelope {
  incarnation: string;
  eventId: string;
  revision: number;
  timestamp: number;
}

export class RefreshRequestError extends Error {
  constructor(readonly status: 400 | 401 | 405 | 413) { super("Invalid refresh request"); }
}

function checkKey(key: Uint8Array) {
  if (!key || key.byteLength < 32) throw new Error("Refresh requires its own signing key of at least 32 bytes");
}

export function decodeRefreshSecret(value: string | undefined): Uint8Array {
  if (!value || !/^[A-Za-z0-9_-]{43,171}$/.test(value)) throw new Error("Invalid refresh configuration");
  const key = Buffer.from(value, "base64url");
  if (key.byteLength < 32 || key.toString("base64url") !== value) throw new Error("Invalid refresh configuration");
  return key;
}

function signature(path: string, timestamp: number, body: Uint8Array, key: Uint8Array) {
  return createHmac("sha256", key).update(`POST\n${path}\n${timestamp}\n`, "utf8").update(body).digest();
}

function validate(envelope: unknown): envelope is RefreshEnvelope {
  if (typeof envelope !== "object" || !envelope || Object.keys(envelope).length !== 4) return false;
  const value = envelope as Partial<RefreshEnvelope>;
  return typeof value.incarnation === "string" && incarnationPattern.test(value.incarnation) &&
    typeof value.eventId === "string" && eventPattern.test(value.eventId) &&
    typeof value.revision === "number" && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    typeof value.timestamp === "number" && Number.isSafeInteger(value.timestamp) && value.timestamp >= 0;
}

export function validateRefreshEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== refreshPath ||
      url.search || url.hash || (url.port && url.port !== "443")) {
    throw new Error("Refresh requires a fixed HTTPS endpoint");
  }
  return url.href;
}

export function createRefreshRequest(endpoint: string, change: { incarnation: string; id: string; revision: number },
  key: Uint8Array, timestamp: number, signal?: AbortSignal) {
  checkKey(key);
  const url = validateRefreshEndpoint(endpoint);
  const envelope = { incarnation: change.incarnation, eventId: change.id, revision: change.revision, timestamp };
  if (!validate(envelope)) throw new Error("Invalid committed refresh identity");
  const body = JSON.stringify(envelope);
  return new Request(url, { method: "POST", redirect: "error", signal, body, headers: {
    "content-type": "application/json",
    [refreshTimestampHeader]: String(timestamp),
    [refreshSignatureHeader]: signature(refreshPath, timestamp, Buffer.from(body, "utf8"), key).toString("hex"),
  } });
}

async function readBounded(request: Request) {
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) throw new RefreshRequestError(400);
  if (length !== null && Number(length) > maxBody) throw new RefreshRequestError(413);
  if (!request.body) throw new RefreshRequestError(400);
  const reader = request.body.getReader();
  const buffer = Buffer.alloc(maxBody);
  let count = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length > maxBody - count) {
        void reader.cancel().catch(() => undefined);
        throw new RefreshRequestError(413);
      }
      buffer.set(chunk.value, count);
      count += chunk.value.length;
    }
  } finally { reader.releaseLock(); }
  if (length !== null && count !== Number(length)) throw new RefreshRequestError(400);
  return buffer.subarray(0, count);
}

export async function verifyRefreshRequest(request: Request, key: Uint8Array, now = Date.now()): Promise<RefreshEnvelope> {
  checkKey(key);
  if (request.method !== "POST") throw new RefreshRequestError(405);
  const url = new URL(request.url);
  if (url.pathname !== refreshPath || url.search || url.hash ||
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new RefreshRequestError(400);
  }
  const clock = request.headers.get(refreshTimestampHeader);
  const mac = request.headers.get(refreshSignatureHeader);
  if (!clock || !/^(0|[1-9]\d{0,15})$/.test(clock) || !mac || !/^[0-9a-f]{64}$/.test(mac)) {
    throw new RefreshRequestError(401);
  }
  const timestamp = Number(clock);
  if (!Number.isSafeInteger(timestamp) || !Number.isSafeInteger(now) || Math.abs(now - timestamp) > maxSkew) {
    throw new RefreshRequestError(401);
  }
  const body = await readBounded(request);
  if (!timingSafeEqual(Buffer.from(mac, "hex"), signature(url.pathname, timestamp, body, key))) throw new RefreshRequestError(401);
  let envelope: unknown;
  try { envelope = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)); }
  catch { throw new RefreshRequestError(400); }
  if (!validate(envelope) || envelope.timestamp !== timestamp) throw new RefreshRequestError(400);
  return envelope;
}
