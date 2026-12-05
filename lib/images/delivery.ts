import { renditionByteCaps, renditionRoles } from "../db/types";
import type { RenditionRole } from "../db/types";

const workerDailyRequests = 100_000;
const msPerUtcDay = 86_400_000;
const approved = new WeakSet<object>();
type PublicOriginAdmission = Readonly<{ activeAt: number; expiresAt: number }>;

export function admitPublicOrigin(input: {
  activeAt: number;
  expiresAt: number;
  netRemainingClassB: number;
  remainingWorkerB: number;
}): PublicOriginAdmission | null {
  if (!input || typeof input !== "object" ||
      !["activeAt", "expiresAt", "netRemainingClassB", "remainingWorkerB"].every(key => Object.hasOwn(input, key))) return null;
  const { activeAt, expiresAt, netRemainingClassB, remainingWorkerB } = input;
  if (![activeAt, expiresAt, netRemainingClassB, remainingWorkerB].every(value => Number.isSafeInteger(value) && value >= 0) ||
      expiresAt <= activeAt || remainingWorkerB > 100_000) return null;
  const days = Math.floor((expiresAt - 1) / msPerUtcDay) - Math.floor(activeAt / msPerUtcDay) + 1;
  const needed = workerDailyRequests * days + remainingWorkerB;
  if (!Number.isSafeInteger(needed) || netRemainingClassB < needed) return null;
  const admission = Object.freeze({ activeAt, expiresAt });
  approved.add(admission);
  return admission;
}

export type MediaRead = (input: {
  method: "GET" | "HEAD";
  role: RenditionRole;
  digest: string;
  signal: AbortSignal;
}) => Promise<{ bytes: number; body?: Uint8Array } | null>;

interface MediaCache {
  get(path: string, signal: AbortSignal): Promise<Response | undefined>;
  put(path: string, response: Response, signal: AbortSignal): Promise<void>;
}

const robotsTag = "noindex, nofollow, noarchive, noimageindex";
const immutableCache = "public, max-age=31536000, immutable";
const pathPattern = new RegExp("^/([0-9a-f]{64})/(" + renditionRoles.join("|") + ")\\.webp$");

function staticResponse(method: string, status: number, message: string, headers?: HeadersInit) {
  const output = new Headers(headers);
  output.set("Content-Type", "text/plain; charset=utf-8");
  output.set("X-Robots-Tag", robotsTag);
  output.set("Cache-Control", "no-store");
  return new Response(method === "HEAD" ? null : message, { status, headers: output });
}

async function verifyBody(body: Uint8Array, digest: string) {
  const data = Uint8Array.from(body);
  if (data.length < 16 || String.fromCharCode(...data.subarray(0, 4)) !== "RIFF" ||
      String.fromCharCode(...data.subarray(8, 12)) !== "WEBP" ||
      new DataView(data.buffer).getUint32(4, true) !== data.length - 8) return null;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("") === digest ? data : null;
}

/** Validate a complete static RIFF/WebP container and bind it to its published digest. */
export async function verifyCompleteWebP(body: Uint8Array, digest: string) {
  const data = await verifyBody(body, digest);
  if (!data) return null;
  const riff = new DataView(data.buffer);
  let hasImage = false;
  for (let offset = 12; offset < data.length;) {
    if (offset + 8 > data.length) return null;
    const tag = String.fromCharCode(...data.subarray(offset, offset + 4));
    const size = riff.getUint32(offset + 4, true);
    const end = offset + 8 + size;
    if (end + (size % 2) > data.length || (size % 2 && data[end] !== 0)) return null;
    if (tag === "VP8 " || tag === "VP8L") {
      if (hasImage || size < (tag === "VP8 " ? 10 : 5)) return null;
      hasImage = true;
    }
    offset = end + (size % 2);
  }
  return hasImage ? data : null;
}

async function withDeadline<T>(run: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("Media operation timed out"));
        controller.abort();
      }, timeoutMs);
    });
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createMediaHandler(options: {
  origin?: MediaRead;
  cache?: MediaCache;
  admission?: PublicOriginAdmission | null;
  clock?: () => number;
  timeoutMs?: number;
}) {
  const { origin, cache, admission, clock = Date.now, timeoutMs = 12_000 } = options;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 12_000) throw new RangeError("Invalid origin timeout");
  const cacheTimeoutMs = Math.min(1_000, timeoutMs);
  return async (request: Request): Promise<Response> => {
    const { method } = request;
    if (method !== "GET" && method !== "HEAD") return staticResponse(method, 405, "Method not allowed", { Allow: "GET, HEAD" });
    const url = new URL(request.url);
    if (url.pathname === "/robots.txt" && url.href === url.origin + url.pathname) {
      return staticResponse(method, 200, "User-agent: *\nDisallow: /\n");
    }
    const match = pathPattern.exec(url.pathname);
    if (!match || url.href !== url.origin + url.pathname) return staticResponse(method, 404, "Not found");
    const [, digest, roleText] = match;
    const role = roleText as RenditionRole;
    try {
      const hit = cache && await withDeadline(signal => cache.get(url.pathname, signal), cacheTimeoutMs);
      if (hit) return new Response(method === "HEAD" ? null : hit.body, { status: 200, headers: hit.headers });
    } catch {
      return staticResponse(method, 503, "Media cache unavailable");
    }
    const now = clock();
    if (!origin || !admission || !approved.has(admission) || !Number.isSafeInteger(now) ||
        now < admission.activeAt || now >= admission.expiresAt) return staticResponse(method, 503, "Media origin disabled");

    try {
      const object = await withDeadline(signal => origin({ method, digest, role, signal }), timeoutMs);
      if (!object) return staticResponse(method, 404, "Not found");
      const { bytes, body } = object;
      if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > renditionByteCaps[role]) {
        return staticResponse(method, 502, "Invalid media response");
      }
      const data = method === "GET" && body?.byteLength === bytes ? await verifyBody(body, digest) : null;
      if (method === "GET" && !data) return staticResponse(method, 502, "Invalid media response");
      const response = new Response(data, { headers: {
        "Content-Type": "image/webp", "Content-Length": String(bytes), "X-Robots-Tag": robotsTag,
        "X-Content-Type-Options": "nosniff", "Cache-Control": immutableCache, ETag: '"' + digest + '"',
      } });
      // Only complete GET bodies populate this cache. A cache write is never required for delivery.
      if (method === "GET" && cache) {
        try { await withDeadline(signal => cache.put(url.pathname, response.clone(), signal), cacheTimeoutMs); } catch { /* Origin result remains valid. */ }
      }
      return response;
    } catch {
      return staticResponse(method, 502, "Media origin unavailable");
    }
  };
}
