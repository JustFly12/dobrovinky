import { resolve4, resolve6 } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { FetchError, httpsUrl, matchesPath, parseRobots, permitted, publicAddress } from "./network-policy";
import type { IngestionOrigin } from "../db/types";
import type { FetchScope } from "./network-policy";
import { redditListingUrl, redditTokenUrl, validRedditCredentials } from "./reddit-policy";
import type { RedditOAuthConfig } from "./reddit-policy";

export type FetchKind = "feed" | "article" | "raster";
export interface GatewayScope extends FetchScope {
  allows?: (url: URL) => boolean;
  conventionalRobotsOnly?: true;
}
type Kind = FetchKind | "robots" | "reddit-token" | "reddit-listing";
type Headers = Record<string, string | undefined>;
type RequestOptions = { authorization: string; userAgent: string; method?: "POST"; body?: string; contentType?: string };
export type Dispatch = (request: { url: URL; address: string; headers: Headers; signal: AbortSignal;
  method?: "POST"; body?: string }) =>
  Promise<{ status: number; headers: Headers; body: AsyncIterable<Uint8Array> }>;
export interface FetchClock { now(): number; sleep(ms: number): Promise<void> }
export interface OriginJournal {
  read(origin: string): Promise<IngestionOrigin>;
  start(origin: string, delayMs: number): Promise<number | null>;
  finish(origin: string, retryAt?: number): Promise<void>;
  readRobots?(origin: string): Promise<{ text: string; expiry: number } | null>;
  cacheRobots?(origin: string, text: string): Promise<void>;
}
export interface Conditional { etag?: string | null; lastModified?: string | null }
export interface FetchResult { status: number; url: URL; headers: Headers; body: Buffer }

const caps: Record<Kind, number> = {
  robots: 512_000, feed: 4_000_000, article: 4_000_000, raster: 12_000_000,
  "reddit-token": 16_000, "reddit-listing": 4_000_000,
};
const types: Record<Kind, string[]> = {
  robots: ["text/plain"],
  feed: ["application/rss+xml", "application/atom+xml", "application/rdf+xml", "application/xml", "text/xml"],
  article: ["text/html", "application/xhtml+xml"],
  raster: ["image/jpeg", "image/png", "image/webp"],
  "reddit-token": ["application/json"],
  "reddit-listing": ["application/json"],
};
export const pollIntervalMs = 900_000;
const dayMs = 86_400_000;
const redirects = new Set([301, 302, 303, 307, 308]);
const agent = "DobrovinkyBot";
const userAgent = agent + "/1.0 (Dobrovinky news reader)";
const realClock: FetchClock = { now: Date.now, sleep: ms => sleep(ms) };

export function backoffMs(failures: number): number {
  return Math.min(dayMs, pollIntervalMs * 2 ** Math.min(failures, 7));
}

async function resolveAll(hostname: string): Promise<string[]> {
  const resolve = async (query: () => Promise<string[]>) => {
    try {
      return await query();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENODATA") return [];
      throw error;
    }
  };
  const answers = await Promise.all([resolve(() => resolve4(hostname)), resolve(() => resolve6(hostname))]);
  return answers.flat();
}

const dispatchHttps: Dispatch = ({ url, address, headers, signal, method, body }) => new Promise((resolve, reject) => {
  const family = isIP(address);
  const req = request(url, {
    method: method ?? "GET", headers, signal, agent: false, rejectUnauthorized: true, servername: url.hostname,
    family, lookup: (_hostname, _options, done) => done(null, address, family),
  }, response => {
    response.on("error", () => { /* The active body iterator observes the same failure. */ });
    const responseHeaders: Headers = {};
    for (const [name, value] of Object.entries(response.headers)) {
      responseHeaders[name] = typeof value === "string" ? value : undefined;
    }
    resolve({ status: response.statusCode ?? 0, headers: responseHeaders, body: response });
  });
  req.on("error", reject);
  req.end(body);
});

async function* cap(body: AsyncIterable<Uint8Array>, limit: number) {
  let seen = 0;
  for await (const chunk of body) {
    seen += chunk.byteLength;
    if (seen > limit) throw new FetchError("byte-limit");
    yield chunk;
  }
}

async function readBody(body: AsyncIterable<Uint8Array>, headers: Headers, limit: number, signal: AbortSignal) {
  const declared = headers["content-length"];
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new FetchError("byte-limit");
  const encoding = headers["content-encoding"]?.trim().toLowerCase() || "identity";
  const encodings = new Map([["gzip", createGunzip], ["br", createBrotliDecompress], ["deflate", createInflate]]);
  const decompress = encodings.get(encoding);
  if (!decompress && encoding !== "identity") throw new FetchError("encoding");
  const wire = cap(body, limit);
  const source = decompress ? Readable.from(wire) : undefined;
  const decoder = decompress?.();
  const close = () => {
    source?.destroy();
    decoder?.destroy();
  };
  signal.addEventListener("abort", close, { once: true });
  if (source && decoder) source.on("error", error => decoder.destroy(error)).pipe(decoder);
  try {
    const chunks: Uint8Array[] = [];
    for await (const chunk of cap(decoder ?? wire, limit)) chunks.push(chunk);
    return Buffer.concat(chunks);
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
}

function retryAfter(value: string | undefined, now: number) {
  if (value && /^\d+$/.test(value)) return Math.min(Number.MAX_SAFE_INTEGER, now + Number(value) * 1000);
  const absolute = value && Date.parse(value);
  return typeof absolute === "number" && absolute >= now ? absolute : now;
}

class Slots {
  private active = 0;
  private readonly pending: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>(resolve => this.pending.push(resolve));
    else this.active++;
    try {
      return await operation();
    } finally {
      const next = this.pending.shift();
      if (next) next();
      else this.active--;
    }
  }
}

export function createSafeFetch(options: {
  dispatch?: Dispatch;
  resolve?: (hostname: string) => Promise<string[]>;
  clock?: FetchClock;
  timeoutMs?: number;
  journal?: OriginJournal;
  backoffHttpFailures?: boolean;
} = {}) {
  const { dispatch = dispatchHttps, resolve = resolveAll, clock = realClock, timeoutMs = 12_000,
    journal, backoffHttpFailures = false } = options;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 12_000) throw new Error("Invalid fetch timeout");
  const global = new Slots(2);
  const origins = new Map<string, {
    slot: Slots; start: number; retryAt: number; failures: number;
    robots?: { expiry: number; value: ReturnType<typeof parseRobots> };
    loadingRobots?: Promise<ReturnType<typeof parseRobots>>;
  }>();
  const forOrigin = (origin: string) => {
    const state = origins.get(origin) ?? { slot: new Slots(1), start: -Infinity, retryAt: 0, failures: 0 };
    origins.set(origin, state);
    return state;
  };

  async function once(url: URL, kind: Kind, delayMs: number, conditional?: Conditional, authorize?: () => Promise<void>,
    requestOptions?: RequestOptions): Promise<FetchResult> {
    const state = forOrigin(url.origin);
    return state.slot.run(async () => {
      const persisted = await journal?.read(url.origin);
      const retryAt = Math.max(state.retryAt, persisted?.retryAt ?? 0);
      if (retryAt > clock.now()) throw new FetchError("origin-backoff", retryAt);
      const eligible = Math.max(state.start, persisted?.lastStartedAt ?? -Infinity) + delayMs;
      const wait = eligible - clock.now();
      if (wait > 20_000) throw new FetchError("origin-delay", Math.min(eligible, Number.MAX_SAFE_INTEGER));
      if (wait > 0) await clock.sleep(wait);
      return global.run(async () => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new FetchError("timeout"));
            controller.abort();
          }, timeoutMs);
        });
        const operation = async () => {
          const addresses = await resolve(url.hostname).catch(() => { throw new FetchError("dns-unavailable"); });
          if (!addresses.length || addresses.some(address => !publicAddress(address))) throw new FetchError("dns-address");
          controller.signal.throwIfAborted();
          const headers: Headers = { "user-agent": requestOptions?.userAgent ?? userAgent,
            accept: types[kind].join(", "), "accept-encoding": "gzip, br, deflate" };
          if (requestOptions) {
            headers.authorization = requestOptions.authorization;
            if (requestOptions.body && requestOptions.contentType) {
              headers["content-type"] = requestOptions.contentType;
              headers["content-length"] = String(Buffer.byteLength(requestOptions.body));
            }
          }
          if (conditional?.etag && /^([Ww]\/)?"[\x21\x23-\x7e]*"$/.test(conditional.etag) && conditional.etag.length <= 512) {
            headers["if-none-match"] = conditional.etag;
          }
          if (conditional?.lastModified && /^[\x20-\x7e]{1,128}$/.test(conditional.lastModified) &&
              Number.isFinite(Date.parse(conditional.lastModified))) headers["if-modified-since"] = conditional.lastModified;
          await authorize?.();
          controller.signal.throwIfAborted();
          const next = await journal?.start(url.origin, delayMs);
          if (next !== undefined && next !== null) throw new FetchError("origin-delay", next);
          controller.signal.throwIfAborted();
          state.start = clock.now();
          const response = await dispatch({ url, address: addresses[0], signal: controller.signal, headers,
            method: requestOptions?.method, body: requestOptions?.body });
          const { status, headers: incoming } = response;
          const normalized = Object.fromEntries(Object.entries(incoming).map(([name, value]) => [name.toLowerCase(), value]));
          let body = Buffer.alloc(0);
          if (status === 200) {
            const mime = normalized["content-type"]?.split(";", 1)[0].trim().toLowerCase();
            if (!mime || !types[kind].includes(mime)) throw new FetchError("mime");
            body = await readBody(response.body, normalized, caps[kind], controller.signal);
          }
          controller.signal.throwIfAborted();
          const absentRobots = kind === "robots" && (status === 404 || status === 410);
          if (status === 429 || status === 503 || (backoffHttpFailures && status >= 400 && !absentRobots)) {
            const failures = Math.max(state.failures, persisted?.failures ?? 0);
            state.failures = failures + 1;
            const reset = kind === "reddit-listing" && /^\d+$/.test(normalized["x-ratelimit-reset"] ?? "")
              ? normalized["x-ratelimit-reset"] : undefined;
            state.retryAt = Math.max(clock.now() + backoffMs(failures), retryAfter(normalized["retry-after"], clock.now()),
              retryAfter(reset, clock.now()));
            await journal?.finish(url.origin, state.retryAt);
            throw new FetchError("http-" + status, state.retryAt);
          }
          // A robots response confirms policy only. It does not clear a publisher's failure streak.
          if (kind !== "robots" && (status === 200 || status === 304)) {
            state.failures = 0;
            await journal?.finish(url.origin);
          }
          return { status, url, headers: normalized, body };
        };
        try {
          return await Promise.race([operation(), timeout]);
        } catch (error) {
          if (error instanceof FetchError) throw error;
          throw new FetchError("transport");
        } finally {
          clearTimeout(timer);
          controller.abort();
        }
      });
    });
  }

  async function latestRobots(origin: string) {
    const state = forOrigin(origin);
    if (state.robots) return state.robots;
    const cached = await journal?.readRobots?.(origin);
    if (cached) state.robots = { value: parseRobots(cached.text, agent), expiry: cached.expiry };
    return state.robots;
  }

  async function robots(url: URL, scope: GatewayScope) {
    const state = forOrigin(url.origin);
    if (state.robots && state.robots.expiry > clock.now()) return state.robots.value;
    state.loadingRobots ??= (async () => {
      const cached = await latestRobots(url.origin);
      if (cached && cached.expiry > clock.now()) return cached.value;
      let next = new URL("/robots.txt", url);
      const delay = Math.max(3000, scope.minimumDelayMs ?? 0, state.robots?.value.delayMs ?? 0);
      try {
        for (let count = 0; count <= 3; count++) {
          const result = await once(next, "robots", delay);
          if (redirects.has(result.status) && result.headers.location && count < 3) {
            const target = httpsUrl(result.headers.location, next);
            const conventional = target.pathname === "/robots.txt" && !target.search;
            if (target.origin !== url.origin || (!conventional && (scope.conventionalRobotsOnly || !permitted(target, scope)))) {
              throw new FetchError("robots-unavailable");
            }
            next = target;
            continue;
          }
          // A verified 404/410 is an explicit absence of policy.
          if (![200, 404, 410].includes(result.status)) throw new FetchError("robots-unavailable");
          const content = new TextDecoder("utf-8", { fatal: true }).decode(result.body);
          if (/^\s*</.test(content)) throw new FetchError("robots-unavailable");
          const value = parseRobots(content, agent);
          await journal?.cacheRobots?.(url.origin, content);
          state.robots = { value, expiry: clock.now() + dayMs };
          return value;
        }
        throw new FetchError("robots-unavailable");
      } catch (error) {
        if (error instanceof FetchError) throw error;
        throw new FetchError("robots-unavailable");
      }
    })().finally(() => { state.loadingRobots = undefined; });
    return state.loadingRobots;
  }

  const fetchPublic = async (input: string, kind: FetchKind, scope: GatewayScope, conditional?: Conditional,
    authorize?: () => Promise<void>): Promise<FetchResult> => {
    let url = httpsUrl(input);
    const initial = url.href;
    for (let count = 0; count <= 3; count++) {
      if (!permitted(url, scope) || (scope.allows && !scope.allows(url))) throw new FetchError("route-denied");
      const exception = scope.robotsException;
      const bypass = exception && exception.origin === url.origin && matchesPath(url.pathname, exception.path);
      const policy = bypass ? (await latestRobots(url.origin))?.value : await robots(url, scope);
      if (!bypass && !policy?.allows(url)) throw new FetchError("robots-denied");
      const result = await once(url, kind, Math.max(3000, scope.minimumDelayMs ?? 0, policy?.delayMs ?? 0),
        url.href === initial ? conditional : undefined, count === 0 ? authorize : undefined);
      if (result.status === 200 || (result.status === 304 && kind === "feed" &&
          url.href === initial && (conditional?.etag || conditional?.lastModified))) return result;
      if (!redirects.has(result.status)) throw new FetchError("http-" + result.status);
      if (!result.headers.location || count === 3) throw new FetchError("redirect-limit");
      url = httpsUrl(result.headers.location, url);
    }
    throw new FetchError("redirect-limit");
  };

  // These fixed, documented API routes require approved credentials. They do
  // not reuse public crawl permissions or follow redirects with credentials.
  async function redditRequest(kind: "reddit-token" | "reddit-listing", delayMs: number, request: RequestOptions,
    conditional?: Conditional) {
    const url = new URL(kind === "reddit-token" ? redditTokenUrl : redditListingUrl);
    const result = await once(url, kind, Math.max(3000, delayMs), conditional, undefined, request);
    if (result.status === 200 || (result.status === 304 && kind === "reddit-listing" &&
        (conditional?.etag || conditional?.lastModified))) return result;
    throw new FetchError(redirects.has(result.status) ? "reddit-api-redirect" : "http-" + result.status);
  }

  const redditUserAgent = (username: string) => "server:dobrovinky.cz:v1.0 (by /u/" + username + ")";
  return Object.assign(fetchPublic, {
    redditToken(credentials: RedditOAuthConfig, delayMs: number) {
      if (!validRedditCredentials(credentials)) throw new FetchError("reddit-oauth-config");
      return redditRequest("reddit-token", delayMs, {
        authorization: "Basic " + Buffer.from(credentials.clientId + ":" + credentials.clientSecret).toString("base64"),
        userAgent: redditUserAgent(credentials.username),
        method: "POST",
        body: "grant_type=client_credentials",
        contentType: "application/x-www-form-urlencoded",
      });
    },
    redditListing(token: string, credentials: RedditOAuthConfig, delayMs: number, conditional?: Conditional) {
      if (!validRedditCredentials(credentials)) throw new FetchError("reddit-oauth-config");
      if (!/^[\w.\-~+/=]{1,2048}$/.test(token)) throw new FetchError("reddit-oauth-token");
      return redditRequest("reddit-listing", delayMs, {
        authorization: "Bearer " + token, userAgent: redditUserAgent(credentials.username),
      }, conditional);
    },
  });
}

export type SafeFetch = ReturnType<typeof createSafeFetch>;
