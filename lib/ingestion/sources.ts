import type { PublisherInput, SourceInput } from "../db/types";
import { httpsUrl, matchesPath, permitted } from "./network-policy";
import type { FetchScope } from "./network-policy";
import { redditListingPath, redditListingUrl } from "./reddit-policy";

export interface Pilot {
  source: SourceInput;
  publisher: PublisherInput;
  articlePath: RegExp;
  imagePaths: readonly string[];
}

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

type SourceIdentity = Pick<SourceInput, "id" | "kind" | "adapterKey" | "adapterVersion" | "url" | "language">;

export function isRedditOAuthSource(source: SourceIdentity) {
  return source.id === redditOAuthSource.id && source.kind === redditOAuthSource.kind &&
    source.adapterKey === redditOAuthSource.adapterKey && source.adapterVersion === redditOAuthSource.adapterVersion &&
    source.url === redditOAuthSource.url && source.language === redditOAuthSource.language;
}

export function linkPublisher(value: string) {
  let url: URL;
  try { url = httpsUrl(value); } catch { return undefined; }
  const pilot = pilots.find(candidate => candidate.publisher.domain === url.hostname);
  const canonical = pilot && normalizeArticleUrl(url.href, pilot);
  return pilot && canonical ? { pilot, canonical } : undefined;
}

export function sourcePilot(source: Omit<SourceIdentity, "kind">) {
  return pilots.find(pilot => pilot.source.id === source.id && pilot.source.adapterKey === source.adapterKey &&
    pilot.source.adapterVersion === source.adapterVersion && pilot.source.url === source.url &&
    pilot.source.language === source.language);
}

export function articlePilot(source: SourceIdentity, publisherId: string, canonicalUrl: string) {
  const pilot = isRedditOAuthSource(source) ? linkPublisher(canonicalUrl)?.pilot : sourcePilot(source);
  return pilot?.publisher.id === publisherId ? pilot : undefined;
}

export function articleRoute(url: URL, pilot: Pilot) {
  if (url.origin !== "https://" + pilot.publisher.domain || url.search) return false;
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return false; }
  return pilot.articlePath.test(path) && !/^\/(?:feed|login|register|subscribe|newsletter|category|tag|wp-[^/]+)\/?$/i.test(path);
}

export function normalizeArticleUrl(value: string, pilot: Pilot, base?: URL) {
  try {
    const url = httpsUrl(value, base);
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_[a-z_]+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    if (!articleRoute(url, pilot)) return undefined;
    // All cached WordPress pilot article routes end in a slash; MIT's Drupal route has no trailing slash.
    if (pilot.source.id === "mit-news") url.pathname = url.pathname.replace(/\/$/, "");
    return url;
  } catch {
    return undefined;
  }
}

export function imageHint(value: string | undefined, base: URL, pilot: Pilot) {
  if (!value) return undefined;
  try {
    const url = httpsUrl(value, base);
    return permitted(url, { paths: pilot.imagePaths }) && !/\.(?:svgz?|gif)(?:$|\/)/i.test(url.pathname) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function imageFetchScope(pilot: Pilot, current: FetchScope) {
  const paths = pilot.imagePaths.flatMap(value => {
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
