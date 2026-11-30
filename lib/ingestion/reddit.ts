import type { SourceItemInput } from "../db/types";
import { linkPrefilter, pollValidators, scopeFor, sha256 } from "./discovery";
import type { DueSource } from "./discovery";
import type { SafeFetch } from "./fetch";
import { whitespace } from "./html";
import { FetchError, permitted } from "./network-policy";
import { redditListingUrl, redditPermalink, validRedditCredentials } from "./reddit-policy";
import type { RedditOAuthConfig } from "./reddit-policy";
import { linkPublisher } from "./sources";

function object(input: unknown): Record<string, unknown> | undefined {
  return input !== null && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : undefined;
}

function decode(bytes: Buffer, error: string) {
  try { return object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))); }
  catch { throw new FetchError(error); }
}

export function redditItems(bytes: Buffer, source: DueSource, observedAt: number) {
  const listing = decode(bytes, "reddit-listing-format");
  const posts = object(listing?.data)?.children;
  if (listing?.kind !== "Listing" || !Array.isArray(posts) || posts.length > 100) throw new FetchError("reddit-listing-format");

  const items: SourceItemInput[] = [];
  const visited = new Set<string>();
  for (const raw of posts) {
    const child = object(raw);
    const post = object(child?.data);
    if (child?.kind !== "t3" || !post || typeof post.subreddit !== "string" ||
        typeof post.id !== "string" || typeof post.permalink !== "string" ||
        typeof post.title !== "string" || typeof post.created_utc !== "number") throw new FetchError("reddit-listing-format");
    if (post.subreddit.toLowerCase() !== "upliftingnews" || !/^[a-z0-9]{1,16}$/.test(post.id) ||
        (post.name !== undefined && post.name !== "t3_" + post.id) || post.is_self !== false ||
        post.is_video === true || post.over_18 === true || post.stickied === true || post.promoted === true || post.removed_by_category) continue;
    if (typeof post.url !== "string") continue;
    const shared = linkPublisher(post.url);
    if (!shared) continue;
    const { canonical, route, supported } = shared;
    const externalId = "t3_" + post.id;
    const discoveryUrl = "https://www.reddit.com" + post.permalink;
    const discoveryPublishedAt = Math.round(post.created_utc * 1000);
    if (!redditPermalink(discoveryUrl, externalId) || !Number.isSafeInteger(discoveryPublishedAt) || discoveryPublishedAt <= 0 ||
        discoveryPublishedAt > observedAt) continue;
    const title = whitespace(post.title);
    if (!title || title.length > 2048) continue;
    if (visited.has(externalId)) continue;
    visited.add(externalId);
    const language = route.publisher.language;
    const headlineTokens = [...new Set(title.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{4,}/gu))].sort().join(" ");
    const filter = linkPrefilter(title, route, source, canonical, supported);
    items.push({
      id: sha256(source.id + ":" + canonical.href), canonicalUrl: canonical.href,
      publisherId: route.publisher.id, discoveryUrl, discoveryPublishedAt, externalId,
      score: typeof post.score === "number" && Number.isSafeInteger(post.score) ? post.score : undefined,
      headline: title, language, observedAt, prefilter: filter,
      cluster: { id: sha256("cluster:" + canonical.href), fingerprint: sha256(language + ":" + headlineTokens), headlineTokens },
      contentDigest: sha256(JSON.stringify([source.adapterVersion, canonical.href, externalId, title, language, discoveryPublishedAt, filter])),
    });
  }
  return items;
}

export function createRedditPoller(credentials: RedditOAuthConfig | undefined, now: () => number) {
  let bearer: { value: string; validUntil: number } | undefined;
  return async (source: DueSource, fetch: SafeFetch, observedAt: number) => {
    if (!validRedditCredentials(credentials)) throw new FetchError("reddit-oauth-config");
    if (!permitted(new URL(redditListingUrl), scopeFor(source))) throw new FetchError("route-denied");
    if (!bearer || bearer.validUntil <= now()) {
      const response = await fetch.redditToken(credentials, source.minimumDelayMs);
      const token = decode(response.body, "reddit-oauth-token");
      if (typeof token?.token_type !== "string" || token.token_type.toLowerCase() !== "bearer" ||
          typeof token.access_token !== "string" || typeof token.expires_in !== "number" ||
          !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0 || token.expires_in > 86_400) {
        throw new FetchError("reddit-oauth-token");
      }
      bearer = { value: token.access_token, validUntil: now() + Math.max(0, token.expires_in - 60) * 1000 };
    }
    let result;
    try { result = await fetch.redditListing(bearer.value, credentials, source.minimumDelayMs, source.poll); }
    catch (error) {
      if (error instanceof FetchError && ["http-401", "http-403", "reddit-oauth-token"].includes(error.reason)) bearer = undefined;
      throw error;
    }
    const validators = pollValidators(result);
    if (result.status === 304) return { kind: "not-modified" as const, ...validators };
    return { kind: "items" as const, items: redditItems(result.body, source, Math.max(observedAt, now())), ...validators };
  };
}
