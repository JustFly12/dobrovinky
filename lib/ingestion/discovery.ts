import { createHash } from "node:crypto";
import type { SourceItemInput } from "../db/types";
import type { PublicationWriter } from "../db/writer";
import { backoffMs } from "./fetch";
import type { SafeFetch } from "./fetch";
import { parseFeed } from "./feed";
import type { FeedItem } from "./feed";
import { FetchError, permitted } from "./network-policy";
import { articleFetchScope, imageFetchScope, imageHint, normalizeArticleUrl, sourcePilot } from "./sources";
import type { ArticleRoute, Pilot } from "./sources";

export type DueSource = Awaited<ReturnType<PublicationWriter["listDueSources"]>>[number];
type Cluster = Awaited<ReturnType<PublicationWriter["findRecentClusters"]>>[number];
const obviousExclusion = /(?:^|[^\p{L}])(?:mass shootings?|school shootings?|terrorist attacks?|plane crashes?|fatal accidents?|serial killers?|murder(?:ed|s)?|massacres?|vražd\p{L}*|masakr\p{L}*|teroristick\p{L}* útok\p{L}*|smrteln\p{L}* nehod\p{L}*)(?!\p{L})/iu;
const disallowedEdition = /^(?:podcasts?|podcast transcript|what we.re reading|politics|crime)$/i;
const stop = new Set(["about", "after", "before", "could", "from", "have", "into", "that", "their", "these", "this", "through", "with", "would", "podle", "která", "které", "který", "jsou", "také", "jako", "před", "jeho"]);

export function sha256(value: Buffer | string) {
  return createHash("sha256").update(value).digest("hex");
}

function words(text: string) {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(token => token.length >= 4 && !stop.has(token));
}

function tokenString(text: string) {
  return [...new Set(words(text))].sort().join(" ");
}

function overlap(a: string, b: string) {
  const left = new Set(a.split(" ").filter(Boolean));
  const right = new Set(b.split(" ").filter(Boolean));
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return { shared, ratio: shared / (left.size + right.size - shared || 1) };
}

function existingStory(item: FeedItem, canonicalUrl: string, language: string, clusters: Cluster[]) {
  const exact = clusters.find(cluster => cluster.canonicalUrl === canonicalUrl);
  if (exact) return { id: exact.id, ambiguous: false };
  const title = tokenString(item.title);
  const possible = clusters.filter(cluster => {
    if (cluster.language && cluster.language !== language) return false;
    const titleOverlap = overlap(title, cluster.headlineTokens);
    return titleOverlap.shared >= 4 && titleOverlap.ratio >= 0.8;
  });
  if (!possible.length) return { ambiguous: false };

  const close = possible.filter(cluster => {
    const sameWindow = item.publishedAt !== undefined && cluster.publishedAt !== null &&
      Math.abs(item.publishedAt - cluster.publishedAt) <= 3 * 86_400_000;
    const perex = overlap(tokenString(item.description ?? ""), tokenString(cluster.description ?? ""));
    return sameWindow && perex.shared >= 5 && perex.ratio >= 0.65;
  });
  return close.length === 1 ? { id: close[0].id, ambiguous: false } : { ambiguous: true };
}

export function scopeFor(source: { kind?: string; hostPaths: string[]; minimumDelayMs: number; robotsException: DueSource["robotsException"] }) {
  return { paths: source.hostPaths, minimumDelayMs: source.minimumDelayMs,
    robotsException: source.kind === "link" ? null : source.robotsException };
}

export function blockedArticlePath(url: URL) {
  return /^\/(?:what-were-reading|podcast-transcript|podcast-episode)/i.test(url.pathname) ||
    /\/podcast-(?:transcript|episode)/i.test(url.pathname);
}

export function linkPrefilter(title: string, route: ArticleRoute, source: DueSource, canonical: URL, supported: boolean): SourceItemInput["prefilter"] {
  if (!supported || blockedArticlePath(canonical)) return { decision: "hold", reason: "discovery-nonarticle" };
  if (!source.categories.includes("UpliftingNews")) return { decision: "hold", reason: "discovery-category" };
  if (obviousExclusion.test(title)) return { decision: "reject", reason: "discovery-keyword" };
  const configured = scopeFor(source);
  if (!permitted(canonical, articleFetchScope(route, configured, canonical))) return { decision: "hold", reason: "discovery-route" };
  if (!("kind" in route) && !imageFetchScope(route, configured).paths.length) return { decision: "hold", reason: "discovery-image-route" };
  return { decision: "pass" };
}

function prefilter(item: FeedItem, image: string | undefined, pilot: Pilot, source: DueSource): SourceItemInput["prefilter"] {
  const edition = (value: string) => value.normalize("NFKC").toLowerCase();
  const accepted = new Set((pilot.source.categories ?? []).map(edition));
  const configured = new Set(source.categories.map(edition).filter(category => accepted.has(category)));
  if (!item.categories.some(category => configured.has(edition(category))) ||
      item.categories.some(category => disallowedEdition.test(category))) {
    return { decision: "hold", reason: "discovery-category" };
  }
  if (obviousExclusion.test(item.title + " " + (item.description ?? ""))) {
    return { decision: "reject", reason: "discovery-keyword" };
  }
  if (!image && !imageFetchScope(pilot, scopeFor(source)).paths.length) {
    return { decision: "hold", reason: "discovery-image-route" };
  }
  return { decision: "pass" };
}

export function normalizeItems(items: FeedItem[], pilot: Pilot, source: DueSource, base: URL, at: number, recent: Cluster[]) {
  const normalized: SourceItemInput[] = [];
  const seenUrls = new Set<string>();
  const seenExternal = new Set<string>();
  const clusters = [...recent];
  for (const item of items) {
    const url = normalizeArticleUrl(item.url, pilot, base);
    if (!url || blockedArticlePath(url)) continue;
    if (seenUrls.has(url.href) || item.id && seenExternal.has(item.id)) continue;
    seenUrls.add(url.href);
    if (item.id) seenExternal.add(item.id);
    const headlineTokens = tokenString(item.title);
    const byUrl = existingStory(item, url.href, source.language, clusters);
    const cluster = {
      id: byUrl.id ?? sha256("cluster:" + url.href),
      fingerprint: sha256(source.language + ":" + headlineTokens),
      headlineTokens,
    };
    const imageScope = imageFetchScope(pilot, scopeFor(source));
    const leadUrl = item.imageUrls.map(proposal => imageHint(proposal, base, pilot)).find(candidate =>
      candidate && permitted(new URL(candidate), imageScope));
    const filter = !permitted(url, scopeFor(source)) ? { decision: "hold" as const, reason: "discovery-route" }
      : byUrl.ambiguous ? { decision: "hold" as const, reason: "discovery-similarity-ambiguous" }
        : prefilter(item, leadUrl, pilot, source);
    normalized.push({
      id: sha256(source.id + ":" + url.href), canonicalUrl: url.href, externalId: item.id, publisherId: pilot.publisher.id,
      discoveryUrl: base.href, headline: item.title, description: item.description, leadUrl,
      language: source.language, publishedAt: item.publishedAt, observedAt: at, cluster, prefilter: filter,
      contentDigest: sha256(JSON.stringify([pilot.source.adapterVersion, item.title, item.description, item.publishedAt,
        source.language, leadUrl, item.categories, filter])),
    });
    if (!byUrl.id) clusters.push({
      ...cluster, canonicalUrl: url.href, observedAt: at, selectedItemId: null, winnerRevision: 0,
      description: item.description ?? null, publishedAt: item.publishedAt ?? null, language: source.language,
    });
  }
  return normalized;
}

export function pollValidators(result: { headers: Record<string, string | undefined> }) {
  const etag = result.headers.etag;
  const lastModified = result.headers["last-modified"];
  return {
    etag: etag && etag.length <= 512 && /^(W\/)?"[\x21\x23-\x7e]*"$/.test(etag) ? etag : undefined,
    lastModified: lastModified && lastModified.length <= 128 && /^[\x20-\x7e]+$/.test(lastModified) &&
      Number.isFinite(Date.parse(lastModified)) ? lastModified : undefined,
  };
}

export async function pollSource(source: DueSource, safeFetch: SafeFetch, recent: Cluster[], at: number) {
  const pilot = sourcePilot(source);
  if (!pilot) throw new FetchError("adapter-unavailable");
  const result = await safeFetch(source.url, "feed", {
    ...scopeFor(source), allows: url => url.href === source.url,
  }, source.poll);
  const validators = pollValidators(result);
  if (result.status === 304) return { kind: "not-modified" as const, ...validators };
  const items = normalizeItems(parseFeed(result.body), pilot, source, result.url, at, recent);
  return { kind: "items" as const, items, ...validators };
}

export function classifyFailure(error: unknown, at: number, failures: number) {
  return {
    reason: error instanceof FetchError ? error.reason : "ingestion-store",
    nextDueAt: Math.min(Number.MAX_SAFE_INTEGER, Math.max(at + backoffMs(failures),
      error instanceof FetchError ? error.retryAt ?? 0 : 0)),
  };
}
