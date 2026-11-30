import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export interface Story {
  id: string;
  title: string;
  intro?: string;
  body: string[];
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
  const webUrl = (field: string) => {
    const url = URL.parse(text(fields[field], field, 4000));
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      throw new Error(`Invalid story URL (${field})`);
    }
    return url.href;
  };

  const id = text(fields.id, "id", 200);
  const title = text(fields.title, "title", 600);
  const intro = fields.intro === undefined ? undefined : text(fields.intro, "intro", 3_000);
  const body = list("body", 1, 500, 30_000);
  if (body.join("").length > 250_000) throw new Error("Article body exceeds the review limit");
  const url = webUrl("url");
  const publisher = text(fields.publisher, "publisher", 200);
  const language = text(fields.language, "language", 55);
  if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/iu.test(language)) throw new Error("Invalid language tag");
  const tags = [...new Set(list("tags", 0, 40, 100))];
  const kind = fields.kind ?? "article";
  if (kind !== "article" && kind !== "brief") throw new Error("Invalid story kind");
  const discoveryUrl = fields.discoveryUrl == null ? undefined : webUrl("discoveryUrl");
  const publishedAt = fields.publishedAt == null ? undefined : text(fields.publishedAt, "publishedAt", 100);
  if (publishedAt && !Number.isFinite(Date.parse(publishedAt))) throw new Error("Invalid publishedAt date");
  const discoveredAt = fields.discoveredAt === undefined ? undefined : text(fields.discoveredAt, "discoveredAt", 40);
  if (discoveredAt && !validDiscoveryTime(discoveredAt)) throw new Error("Invalid discoveredAt timestamp");

  const snapshot: Omit<Story, "contentHash"> = {
    id, title, ...(intro === undefined ? {} : { intro }), body, url, publisher, language, tags, kind,
    ...(discoveryUrl ? { discoveryUrl } : {}), ...(publishedAt ? { publishedAt } : {}),
    ...(discoveredAt ? { discoveredAt } : {}),
  };
  const contentHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  return { ...snapshot, contentHash };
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
