import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export const hostedArticleOrigin = "https://grist.org";
const gristArticleUrl = `${hostedArticleOrigin}/energy/the-world-doesnt-need-solar-or-wind-it-needs-solar-and-wind/`;

interface Credit {
  label: string;
  url: string;
}

interface BodyLink {
  paragraph: number;
  start: number;
  end: number;
  url: string;
}

export interface Story {
  id: string;
  title: string;
  intro?: string;
  byline?: string;
  topCredit?: Credit;
  endCredit?: Credit;
  body: string[];
  bodyLinks?: BodyLink[];
  hostedArticle?: { url: string; textSha256: string };
  url: string;
  publisher: string;
  language: string;
  tags: string[];
  kind: "article" | "brief";
  discoveryUrl?: string;
  publishedAt?: string;
  discoveredAt?: string;
  contentHash: string;
}

function splitsSurrogatePair(value: string, offset: number) {
  const before = value.charCodeAt(offset - 1);
  const after = value.charCodeAt(offset);
  return before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF;
}

function validDiscoveryTime(value: string) {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)) {
    return false;
  }
  const day = value.slice(0, 10);
  const calendar = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(Date.parse(value)) && Number.isFinite(calendar.getTime()) && calendar.toISOString().startsWith(day);
}

export function parseStory(input: unknown): Story {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Expected a story object");
  const fields = input as Record<string, unknown>;
  const text = (value: unknown, field: string, max: number) => {
    if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0")) {
      throw new Error(`Invalid ${field}`);
    }
    return value.trim();
  };
  const list = (field: string, min: number, max: number, itemMax: number) => {
    const value = fields[field];
    if (!Array.isArray(value) || value.length < min || value.length > max) throw new Error(`Invalid ${field}`);
    return value.map((item) => text(item, field, itemMax));
  };
  const record = (value: unknown, field: string) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid ${field}`);
    return value as Record<string, unknown>;
  };
  const webUrl = (value: unknown, field: string) => {
    const url = URL.parse(text(value, field, 4000));
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      throw new Error(`Invalid story URL (${field})`);
    }
    return url.href;
  };
  const credit = (field: "topCredit" | "endCredit") => {
    if (fields[field] === undefined) return undefined;
    const { label, url } = record(fields[field], field);
    return { label: text(label, `${field}.label`, 1000), url: webUrl(url, `${field}.url`) };
  };

  const id = text(fields.id, "id", 200);
  const title = text(fields.title, "title", 600);
  const intro = fields.intro === undefined ? undefined : text(fields.intro, "intro", 3_000);
  const byline = fields.byline === undefined ? undefined : text(fields.byline, "byline", 1_000);
  const topCredit = credit("topCredit");
  const endCredit = credit("endCredit");
  const isHosted = fields.hostedArticle !== undefined;
  const body = list("body", isHosted ? 0 : 1, isHosted ? 0 : 500, 30_000);
  if (body.join("").length > 250_000) throw new Error("Article body exceeds the review limit");
  const bodyLinks = parseBodyLinks();
  const url = webUrl(fields.url, "url");
  const publisher = text(fields.publisher, "publisher", 200);
  const language = text(fields.language, "language", 55);
  if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/iu.test(language)) throw new Error("Invalid language tag");
  const tags = [...new Set(list("tags", 0, 40, 100))];
  const kind = fields.kind ?? "article";
  if (kind !== "article" && kind !== "brief") throw new Error("Invalid story kind");
  const hostedArticle = parseHostedArticle();
  const discoveryUrl = fields.discoveryUrl == null ? undefined : webUrl(fields.discoveryUrl, "discoveryUrl");
  const publishedAt = fields.publishedAt == null ? undefined : text(fields.publishedAt, "publishedAt", 100);
  if (publishedAt && !Number.isFinite(Date.parse(publishedAt))) throw new Error("Invalid publishedAt date");
  const discoveredAt = fields.discoveredAt === undefined ? undefined : text(fields.discoveredAt, "discoveredAt", 40);
  if (discoveredAt && !validDiscoveryTime(discoveredAt)) throw new Error("Invalid discoveredAt timestamp");

  const snapshot: Omit<Story, "contentHash"> = {
    id, title, ...(intro === undefined ? {} : { intro }), body, url, publisher, language, tags, kind,
    ...(discoveryUrl ? { discoveryUrl } : {}), ...(publishedAt ? { publishedAt } : {}),
    ...(discoveredAt ? { discoveredAt } : {}),
    ...(byline ? { byline } : {}),
    ...(topCredit ? { topCredit } : {}),
    ...(endCredit ? { endCredit } : {}),
    ...(bodyLinks.length ? { bodyLinks } : {}),
    ...(hostedArticle ? { hostedArticle } : {}),
  };
  const contentHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  return { ...snapshot, contentHash };

  function parseHostedArticle(): Story["hostedArticle"] {
    if (!isHosted) return undefined;
    const pointer = record(fields.hostedArticle, "hostedArticle");
    const hostedUrl = webUrl(pointer.url, "hostedArticle.url");
    const { textSha256 } = pointer;
    if (kind !== "article" || !intro || !byline ||
        url.split("#")[0] !== gristArticleUrl ||
        (hostedUrl !== gristArticleUrl && hostedUrl !== `${gristArticleUrl}#content`) ||
        typeof textSha256 !== "string" || !/^[0-9a-f]{64}$/u.test(textSha256)) {
      throw new Error("Invalid hostedArticle");
    }
    return { url: hostedUrl, textSha256 };
  }

  function parseBodyLinks(): BodyLink[] {
    if (fields.bodyLinks === undefined) return [];
    if (!Array.isArray(fields.bodyLinks)) throw new Error("Invalid bodyLinks");
    const links = fields.bodyLinks.map(value => {
      const { paragraph, start, end, url } = record(value, "bodyLinks entry");
      if (typeof paragraph !== "number" || !Number.isInteger(paragraph) || paragraph < 0 || paragraph >= body.length ||
          typeof start !== "number" || !Number.isInteger(start) ||
          typeof end !== "number" || !Number.isInteger(end) || start < 0 || end <= start) {
        throw new Error("Invalid bodyLinks range");
      }
      const paragraphText = body[paragraph];
      if (end > paragraphText.length || splitsSurrogatePair(paragraphText, start) || splitsSurrogatePair(paragraphText, end)) {
        throw new Error("Invalid bodyLinks range");
      }
      return { paragraph, start, end, url: webUrl(url, "bodyLinks.url") };
    }).sort((a, b) => a.paragraph - b.paragraph || a.start - b.start);
    if (links.some((link, index) => {
      const prior = links[index - 1];
      return prior?.paragraph === link.paragraph && prior.end > link.start;
    })) {
      throw new Error("Overlapping bodyLinks ranges");
    }
    return links;
  }
}

export async function loadStories(filename: string): Promise<Story[]> {
  const source = await readFile(filename, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "[]";
    throw error;
  });
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("The review corpus contains invalid JSON.");
  }
  if (!Array.isArray(value)) throw new Error("The review corpus must be a JSON array.");
  const ids = new Set<string>();
  return value.map((item, index) => {
    try {
      const story = parseStory(item);
      if (ids.has(story.id)) throw new Error("Duplicate story ID");
      ids.add(story.id);
      return story;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid entry";
      throw new Error(`Story ${index + 1}: ${message}.`);
    }
  });
}

export function storyKey(story: Pick<Story, "id" | "contentHash">) {
  return JSON.stringify([story.id, story.contentHash]);
}
