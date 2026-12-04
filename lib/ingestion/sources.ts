import type { PublisherInput, SourceInput } from "../db/types";
import type { GatewayScope } from "./fetch";
import { httpsUrl, matchesPath, permitted } from "./network-policy";
import type { FetchScope } from "./network-policy";
import { redditListingPath, redditListingUrl } from "./reddit-policy";

export interface Pilot {
  source: SourceInput;
  publisher: PublisherInput;
  articlePath: RegExp;
  imagePaths: readonly string[];
}

export interface DiscoveredArticleRoute {
  kind: "discovered";
  canonicalUrl: string;
  publisher: PublisherInput;
}

export type ArticleRoute = Pilot | DiscoveredArticleRoute;

const singlePost = /^\/[\p{L}\p{N}-]+\/$/u;
function route(id: string, name: string, domain: string, language: string, feedPath: string, rank: number,
  categories: string[], articlePath: RegExp, imagePath: string, termsUrl?: string): Pilot {
  const origin = "https://" + domain;
  return {
    source: {
      id, kind: "news", adapterKey: id, adapterVersion: id + "/1", url: origin + feedPath,
      attribution: name, language, rank, termsUrl, categories, hostPaths: [origin + "/"], revision: 1,
    },
    publisher: { id, name, domain, language, revision: 1 },
    articlePath,
    imagePaths: [origin + imagePath],
  };
}

export const pilots = [
  route("sciencemag-cz", "Sciencemag.cz", "sciencemag.cz", "cs", "/feed/", 2,
    ["Věda", "Historie", "Technologie", "Astronomie", "Biologie", "Fyzika", "Chemie", "Vesmír", "Matematika", "Technika", "Lingvistika", "Zoologie"],
    singlePost, "/wp-content/uploads/"),
  route("mit-news", "MIT News", "news.mit.edu", "en", "/rss/feed", 3,
    ["Research", "Startups", "Design", "Arts", "Invention", "Energy", "Materials", "Computers",
      "Computer science and technology", "Artificial intelligence"], /^\/(?:\d{4}\/)?[a-z\d-]+-\d{4}\/?$/,
    "/sites/default/files/", "https://news.mit.edu/terms-of-use"),
  route("upworthy", "Upworthy", "www.upworthy.com", "en", "/feed/", 4,
    ["Culture", "Joy", "Science", "Animals", "Good News", "Humanity", "People", "History", "Curiosity",
      "Family", "Community", "Wholesome", "Inspiring", "People Skills", "Pop Culture", "Nostalgia", "Innovation"], singlePost, "/wp-content/uploads/"),
  route("reasons-to-be-cheerful", "Reasons to be Cheerful", "reasonstobecheerful.world", "en", "/feed/", 5,
    ["Climate + Environment", "Farms + Food", "Cities + Towns", "Arts + Culture", "Education", "Science + Technology"],
    singlePost, "/wp-content/uploads/", "https://reasonstobecheerful.world/editorial-and-ethics-policy/"),
  route("the-optimist-daily", "The Optimist Daily", "www.optimistdaily.com", "en", "/feed/", 6,
    ["Arts & Culture", "Education", "Science", "Technology", "Environment", "Lifestyle", "Homelife", "Health",
      "Optimist Changemakers"], /^\/\d{4}\/\d{2}\/[a-z\d-]+\/$/, "/wp-content/uploads/",
    "https://www.optimistdaily.com/terms-and-conditions-2/"),
] as const;

export const unavailableReddit: SourceInput = {
  id: "reddit-r-upliftingnews", kind: "link", adapterKey: "unavailable", adapterVersion: "unavailable/1",
  url: "https://www.reddit.com/r/UpliftingNews/.rss", language: "en", attribution: "r/UpliftingNews",
  termsUrl: "https://redditinc.com/policies/data-api-terms", rank: 1, revision: 1,
};

export const redditOAuthSource: SourceInput = {
  id: "reddit-r-upliftingnews-oauth", kind: "link", adapterKey: "reddit-oauth", adapterVersion: "reddit-oauth/1",
  url: redditListingUrl, language: "en", attribution: "r/UpliftingNews", categories: ["UpliftingNews"],
  hostPaths: [redditListingPath, ...pilots.map(pilot => "https://" + pilot.publisher.domain + "/")],
  termsUrl: "https://redditinc.com/policies/data-api-terms", rank: 1, revision: 1,
};

export const uploadedLinkSource = {
  id: "uploaded-publisher-links", kind: "link", adapterKey: "uploaded-links", adapterVersion: "uploaded-links/1",
  url: "https://uploaded-publisher-links.invalid/", language: "und", attribution: "Uploaded publisher links",
  hostPaths: pilots.flatMap(pilot => pilot.source.hostPaths ?? []), rank: 20, revision: 1,
} satisfies SourceInput;
export const uploadedLinkBatchLimit = 200;

type SourceIdentity = Pick<SourceInput, "id" | "kind" | "adapterKey" | "adapterVersion" | "url" | "language">;

export function isRedditOAuthSource(source: SourceIdentity) {
  return source.id === redditOAuthSource.id && source.kind === redditOAuthSource.kind &&
    source.adapterKey === redditOAuthSource.adapterKey && source.adapterVersion === redditOAuthSource.adapterVersion &&
    source.url === redditOAuthSource.url && source.language === redditOAuthSource.language;
}

export function isUploadedLinkSource(source: SourceIdentity) {
  return source.id === uploadedLinkSource.id && source.kind === uploadedLinkSource.kind &&
    source.adapterKey === uploadedLinkSource.adapterKey && source.adapterVersion === uploadedLinkSource.adapterVersion &&
    source.url === uploadedLinkSource.url && source.language === uploadedLinkSource.language;
}

const redditDomain = /(?:^|\.)(?:reddit\.com|redd\.it|redditmedia\.com|redditstatic\.com)$/;
const nonArticleDomain = /(?:^|\.)(?:youtube\.com|youtu\.be|tiktok\.com|facebook\.com|instagram\.com|x\.com|twitter\.com|vimeo\.com|imgur\.com)$/;
const nonArticlePath = /(?:^\/(?:feed|login|register|subscribe|newsletter|category|tag|wp-[^/]+)\/?$|\.(?:pdf|xml|json|mp[34]|mov|webm|jpe?g|png|gif|webp|svgz?)(?:$|\/))/i;
const credentialParam = /^(?:access_token|authorization|token|sig(?:nature)?|x-amz-.*|x-goog-.*|api[_-]?key)$/i;

function stripTracking(url: URL) {
  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:utm_[a-z_]+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  }
}

export function linkPublisher(value: string): { route: ArticleRoute; canonical: URL; supported: boolean } | undefined {
  let url: URL;
  let path: string;
  try {
    if (/^http:\/\//i.test(value)) {
      if (new URL(value).port) return undefined;
      value = "https://" + value.slice(7).replace(/^([^/?#]+):0*80(?=[/?#]|$)/, "$1");
    }
    url = httpsUrl(value);
    path = decodeURIComponent(url.pathname);
  } catch { return undefined; }
  if (redditDomain.test(url.hostname) || /(?:^|\.)(?:localhost|local|internal|onion|invalid|test)$/.test(url.hostname) ||
      [...url.searchParams.keys()].some(key => credentialParam.test(key))) return undefined;
  stripTracking(url);
  const pilot = pilots.find(candidate => candidate.publisher.domain === url.hostname);
  if (pilot) {
    const canonical = normalizeArticleUrl(url.href, pilot);
    return { route: pilot, canonical: canonical ?? url, supported: Boolean(canonical) };
  }
  const domain = url.hostname;
  const route: DiscoveredArticleRoute = { kind: "discovered", canonicalUrl: url.href,
    publisher: { id: "reddit-host:" + domain, domain, name: domain, language: "und", revision: 0 } };
  return { route, canonical: url, supported: !nonArticleDomain.test(domain) &&
    !nonArticlePath.test(path) && (path !== "/" || Boolean(url.search)) };
}

export function sourcePilot(source: Omit<SourceIdentity, "kind">) {
  return pilots.find(pilot => pilot.source.id === source.id && pilot.source.adapterKey === source.adapterKey &&
    pilot.source.adapterVersion === source.adapterVersion && pilot.source.url === source.url &&
    pilot.source.language === source.language);
}

export function articleRouteFor(source: SourceIdentity, publisherId: string, canonicalUrl: string, publisherDomain: string) {
  if (!isRedditOAuthSource(source) && !isUploadedLinkSource(source)) {
    const pilot = sourcePilot(source);
    return pilot?.publisher.id === publisherId ? pilot : undefined;
  }
  const linked = linkPublisher(canonicalUrl);
  if (!linked?.supported || linked.canonical.href !== canonicalUrl || linked.route.publisher.domain !== publisherDomain) return undefined;
  return linked.route;
}

function articleRoute(url: URL, pilot: Pilot) {
  if (url.origin !== "https://" + pilot.publisher.domain || url.search) return false;
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return false; }
  return pilot.articlePath.test(path) && !/^\/(?:feed|login|register|subscribe|newsletter|category|tag|wp-[^/]+)\/?$/i.test(path);
}

export function normalizeArticleUrl(value: string, route: ArticleRoute, base?: URL) {
  try {
    const url = httpsUrl(value, base);
    stripTracking(url);
    if ("kind" in route) return url.href === route.canonicalUrl ? url : undefined;
    if (!articleRoute(url, route)) return undefined;
    // All cached WordPress pilot article routes end in a slash; MIT's Drupal route has no trailing slash.
    if (route.source.id === "mit-news") url.pathname = url.pathname.replace(/\/$/, "");
    return url;
  } catch {
    return undefined;
  }
}

export function imageHint(value: string | undefined, base: URL, route: ArticleRoute) {
  if (!value) return undefined;
  try {
    const url = httpsUrl(value, base);
    const allowed = "kind" in route ? url.origin === new URL(route.canonicalUrl).origin
      : permitted(url, { paths: route.imagePaths });
    return allowed && !/\.(?:svgz?|gif)(?:$|\/)/i.test(url.pathname) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function discoveredScope(route: DiscoveredArticleRoute, current: FetchScope, expected: URL) {
  // An operator path for this origin narrows admission. Legacy link sources
  // list only pilot paths, so inherited paths for other origins are irrelevant.
  const atOrigin = current.paths.filter(path => httpsUrl(path).origin === expected.origin);
  const allowed = expected.origin === new URL(route.canonicalUrl).origin &&
    (!atOrigin.length || permitted(expected, { paths: atOrigin }));
  return { ...current, paths: allowed ? [expected.origin + expected.pathname] : [],
    allows: (candidate: URL) => candidate.href === expected.href, conventionalRobotsOnly: true as const };
}

export function articleFetchScope(route: ArticleRoute, current: FetchScope, expected: URL): GatewayScope {
  if ("kind" in route) return expected.href === route.canonicalUrl
    ? discoveredScope(route, current, expected) : { ...current, paths: [] };
  return { ...current, allows: (candidate: URL) => normalizeArticleUrl(candidate.href, route)?.href === expected.href };
}

export function imageFetchScope(route: ArticleRoute, current: FetchScope, assetUrl?: string): GatewayScope {
  if ("kind" in route) return assetUrl && imageHint(assetUrl, new URL(route.canonicalUrl), route) === assetUrl
    ? discoveredScope(route, current, httpsUrl(assetUrl)) : { ...current, paths: [] };
  const paths = route.imagePaths.flatMap(value => {
    const allowed = new URL(value);
    return current.paths.flatMap(rule => {
      const configured = httpsUrl(rule);
      if (configured.origin !== allowed.origin || configured.search) return [];
      if (matchesPath(allowed.pathname, configured.pathname)) return [allowed.href];
      if (matchesPath(configured.pathname, allowed.pathname)) return [configured.href];
      return [];
    });
  });
  return { ...current, paths: [...new Set(paths)] };
}
