import { SaxesParser, type SaxesTagNS } from "saxes";
import { safeText, whitespace } from "./html";
import { FetchError } from "./network-policy";

export interface FeedItem {
  title: string;
  url: string;
  id?: string;
  description?: string;
  publishedAt?: number;
  categories: string[];
  imageUrls: string[];
}

const atom = "http://www.w3.org/2005/Atom";
const media = "http://search.yahoo.com/mrss/";
const rdf = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const rss1 = "http://purl.org/rss/1.0/";
const dc = "http://purl.org/dc/elements/1.1/";
const maximumItems = 500;

const isoDate = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/i;
const rssDate = /^(?:[a-z]{3},?\s+)?\d{1,2}\s+[a-z]{3}\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?\s+(?:[+-]\d{4}|UT|UTC|GMT|[ECMP][SD]T)$/i;

export function feedDate(text?: string) {
  const date = text?.trim();
  if (!date || (!isoDate.test(date) && !rssDate.test(date))) return undefined;
  const at = Date.parse(date);
  return Number.isSafeInteger(at) && at >= 0 ? at : undefined;
}

export function parseFeed(bytes: Buffer): FeedItem[] {
  const parser = new SaxesParser({ xmlns: true });
  let depth = 0;
  let format: "rss" | "rdf" | "atom" | undefined;
  let channel = false;
  let current: FeedItem | undefined;
  let entryDepth = 0;
  let seen = 0;
  let field: { name: string; depth: number; text: string } | undefined;
  const items: FeedItem[] = [];
  const malformed = () => { throw new FetchError("feed-malformed"); };
  const attr = (tag: SaxesTagNS, name: string) => tag?.attributes[name]?.value;
  const image = (value?: string) => {
    if (current && value && value.length <= 2048 && current.imageUrls.length < 12) current.imageUrls.push(value);
  };
  const addCategory = (value: string) => {
    if (current && value && value.length <= 160 && current.categories.length < 80) current.categories.push(value);
  };

  parser.on("doctype", malformed);
  parser.on("error", malformed);
  parser.on("opentag", tag => {
    depth++;
    if (depth > 96) malformed();
    const { local, uri } = tag;
    if (depth === 1) {
      if (local === "rss" && !uri) format = "rss";
      else if (local === "RDF" && uri === rdf) format = "rdf";
      else if (local === "feed" && uri === atom) format = "atom";
      else malformed();
      return;
    }
    if (depth === 2 && local === "channel" && (format === "rss" && !uri || format === "rdf" && uri === rss1)) {
      channel = true;
    }
    const isEntry = (format === "rss" && depth === 3 && channel && local === "item" && !uri) ||
      (format === "rdf" && depth === 2 && local === "item" && uri === rss1) ||
      (format === "atom" && depth === 2 && local === "entry" && uri === atom);
    if (isEntry) {
      if (++seen > maximumItems) throw new FetchError("feed-item-limit");
      current = { title: "", url: "", categories: [], imageUrls: [] };
      entryDepth = depth;
      return;
    }
    if (!current) return;
    if (uri === media && (local === "thumbnail" || local === "content" &&
        (attr(tag, "medium") === "image" || attr(tag, "type")?.startsWith("image/")))) image(attr(tag, "url"));
    if (depth !== entryDepth + 1) return;
    const native = format === "atom" ? uri === atom : format === "rdf" ? uri === rss1 : !uri;
    if (native && (local === "link" || local === "enclosure")) {
      if (local === "link" && format === "atom" && (!attr(tag, "rel") || attr(tag, "rel") === "alternate")) {
        current.url ||= attr(tag, "href") ?? "";
      }
      if ((local === "enclosure" || attr(tag, "rel") === "enclosure") && attr(tag, "type")?.startsWith("image/")) {
        image(attr(tag, "url") ?? attr(tag, "href"));
      }
    }
    if (native && local === "category") addCategory(attr(tag, "term") ?? "");
    if (native && ["title", "link", "description", "summary", "pubDate", "published", "updated", "id", "guid", "category"].includes(local) ||
        uri === dc && (local === "date" || local === "subject")) field = { name: local, depth, text: "" };
  });

  const text = (content: string) => {
    if (field && field.text.length <= 16_384) field.text += content.slice(0, 16_385 - field.text.length);
  };
  parser.on("text", text);
  parser.on("cdata", text);
  parser.on("closetag", () => {
    if (current && field && field.depth === depth) {
      const { name, text } = field;
      const value = whitespace(text);
      if (name === "title" && value.length <= 4096) current.title ||= safeText(value);
      if (name === "link" && value.length <= 2048 && format !== "atom") current.url ||= value;
      if ((name === "id" || name === "guid") && value && value.length <= 1024) current.id ||= value;
      if ((name === "summary" || name === "description") && value.length <= 16_384) {
        const description = safeText(value);
        if (description) current.description ||= description;
      }
      if (name === "category" || name === "subject") addCategory(value);
      if (name === "published" || name === "pubDate" || name === "date" || (name === "updated" && current.publishedAt === undefined)) {
        const at = feedDate(value);
        if (at !== undefined) current.publishedAt = at;
      }
      field = undefined;
    }
    if (current && depth === entryDepth) {
      if (current.title && current.url) items.push(current);
      current = undefined;
    }
    depth--;
  });

  try {
    parser.write(new TextDecoder("utf-8", { fatal: true }).decode(bytes)).close();
  } catch (error) {
    if (error instanceof FetchError) throw error;
    malformed();
  }
  if (!format || (format !== "atom" && !channel) || (seen > 0 && items.length === 0)) malformed();
  return items;
}
