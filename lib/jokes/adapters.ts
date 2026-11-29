import { elements, hasClass, hidden, isElement, parseHtml, visuallyHidden, type Element } from "../ingestion/html";
import { httpsUrl } from "../ingestion/network-policy";

export const adapters = {
  alik: { origin: "https://www.alik.cz", route: /^\/v\/kratke(?:\/[1-9]\d*)?\/?$/, entry: "/v/kratke", encoding: "utf-8", label: "Alík.cz" },
  yin: { origin: "https://vtipy.yin.cz", route: /^\/(?:pro-deti|o-zviratkach|z-pohadky|o-skole|o-pepickovi)(?:\/[1-9]\d*)?\/$/, entry: "/pro-deti/", encoding: "iso-8859-2", label: "Vtipy.yin.cz" },
  best: { origin: "https://bestvtip.cz", route: /^(?:\/|\/vtipy-o-(?:detech|zviratech))$/, entry: "/", encoding: "utf-8", label: "BestVtip.cz" },
  csvd: { origin: "https://csvd.cz", route: /^\/[a-z0-9-]+\/[a-z0-9-]+\/$/, entry: "/kategorie/deti/", encoding: "utf-8", label: "ČSVD Vtipy" },
} as const;
export type JokeAdapter = keyof typeof adapters;
export const JOKE_ADAPTER_VERSION = "joke-html-v3";
export interface ExtractedJoke {
  ordinal: number;
  externalId: string | null;
  attributionUrl: string;
  text: string;
}

export function isJokeAdapter(value: string): value is JokeAdapter {
  return Object.hasOwn(adapters, value);
}

export const jokeSourceId = (adapter: string) => "jokes-" + adapter;

export function isPreviousJokeAdapter(version: string) {
  return version === "joke-html-v1" || version === "joke-html-v2";
}

export function isManagedJokeUrl(url: string) {
  try {
    const origin = new URL(url).origin;
    return Object.values(adapters).some(adapter => adapter.origin === origin);
  } catch {
    return false;
  }
}

export function requiresJokeExtraction(source: { id: string; key: string; version: string; url: string }) {
  return isJokeAdapter(source.key) || source.version.startsWith("joke-html-") ||
    Object.keys(adapters).some(key => source.id === jokeSourceId(key)) || isManagedJokeUrl(source.url);
}

export interface JokePage {
  adapter: JokeAdapter;
  url: string;
  body: Uint8Array;
  listingUrl?: string;
}

export function acceptsJokePage(source: JokeAdapter, url: URL) {
  const { origin, route } = adapters[source];
  return url.origin === origin && route.test(url.pathname) &&
    (!url.search || source === "best" && /^\?page=[1-9]\d*$/.test(url.search)) &&
    !(source === "csvd" && url.pathname.startsWith("/kategorie/"));
}

function sameOriginLink(value: string | undefined, base: URL, path: RegExp) {
  if (!value) return null;
  try {
    const url = httpsUrl(value, base);
    return url.origin === base.origin && !url.search && path.test(url.pathname) ? url.href : null;
  } catch {
    return null;
  }
}

function ancestor(element: Element, match: (parent: Element) => boolean) {
  for (let node = element.parent; node && isElement(node); node = node.parent) {
    if (match(node)) return node;
  }
  return undefined;
}

const inlineTags = new Set(["a", "b", "big", "cite", "code", "del", "em", "i", "ins", "kbd", "mark", "s", "small",
  "span", "strong", "sub", "sup", "time", "u"]);
function unsupportedStyle(node: Element) {
  const style = (node.attribs.style ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
  return style.includes("\\") || /(?:^|;)\s*(?:display|white-space|opacity|visibility|content-visibility)\s*:/i.test(style);
}
const unsuitableContainer = (node: Element) => node.name === "pre" || hidden(node) || unsupportedStyle(node);
const htmlSpace = /[\t\n\f\r ]+/g;
const visibleText = (text: string) => /[^\t\n\f\r ]/.test(text);

function displayText(root: Element): string | null {
  if (unsupportedStyle(root)) return null;
  const pieces: string[] = [];
  const pending: { node?: Element["children"][number] }[] = [...root.children].reverse().map(node => ({ node }));
  let boundary = false;
  let lineHasText = false;
  while (pending.length) {
    const { node } = pending.pop()!;
    if (!node) { boundary = true; continue; }
    if (node.type === "text") {
      const hasText = visibleText(node.data);
      if (boundary && !hasText) continue;
      if (boundary && lineHasText) pieces.push("\n");
      pieces.push(node.data.replace(htmlSpace, " "));
      lineHasText ||= hasText;
      boundary = false;
      continue;
    }
    if (!isElement(node)) continue;
    if (node.name === "script" || node.name === "style") return null;
    if (visuallyHidden(node)) continue;
    if (unsupportedStyle(node)) return null;
    if (node.name === "br") {
      pieces.push("\n");
      boundary = false;
      lineHasText = false;
      continue;
    }
    if (node.name === "p") {
      boundary = true;
      pending.push({ node: undefined });
    } else if (!inlineTags.has(node.name)) {
      return null;
    }
    for (let index = node.children.length - 1; index >= 0; index--) pending.push({ node: node.children[index] });
  }
  return pieces.join("").split("\n").map(line => line.replace(/ +/g, " ").replace(/^ | $/g, "")).join("\n");
}

function csvdText(wrapper: Element): string | null {
  if (unsuitableContainer(wrapper) || ancestor(wrapper, unsuitableContainer)) return null;
  const paragraphs: string[] = [];
  for (const node of wrapper.children) {
    if (node.type === "text" && visibleText(node.data)) return null;
    if (!isElement(node)) continue;
    if (node.name === "script" || node.name === "style") return null;
    if (visuallyHidden(node)) continue;
    if (node.name !== "p") return null;
    const text = displayText(node);
    if (text === null) return null;
    paragraphs.push(text);
  }
  while (paragraphs[0] === "") paragraphs.shift();
  while (paragraphs.at(-1) === "") paragraphs.pop();
  return paragraphs.join("\n");
}

export function extractJokePage(source: JokeAdapter, pageUrl: string, body: Uint8Array): ExtractedJoke[] {
  const page = httpsUrl(pageUrl);
  if (!acceptsJokePage(source, page) || body.byteLength > 4_000_000) throw new Error("Invalid cached joke page");
  const doc = parseHtml(new TextDecoder(adapters[source].encoding, { fatal: true }).decode(body));

  if (source === "csvd") {
    const wrappers = elements(doc, node => hasClass(node, "tts_content_wrapper_1"));
    if (wrappers.length !== 1) return [];
    const text = csvdText(wrappers[0]);
    return text && visibleText(text) ? [{ ordinal: 1, externalId: page.href, attributionUrl: page.href, text }] : [];
  }

  const selector = source === "alik" ? "vtip-text" : source === "yin" ? "vt" : "prose-joke";
  const cards = elements(doc, node => node.name === "div" && hasClass(node, selector));
  const activeMarkup = (node: Element) => node.name === "script" || node.name === "style";
  return cards.flatMap((card, index) => {
    if (unsuitableContainer(card) || ancestor(card, unsuitableContainer) || elements(card, activeMarkup).length) return [];
    if (source === "yin" && elements(card, node => node.name === "a").length) return [];
    let externalId: string | null = null;
    let attributionUrl = page.href;
    if (source === "alik") {
      const parent = ancestor(card, node => hasClass(node, "vtip"));
      if (ancestor(card, node => hasClass(node, "vtip-vysvetlivka"))) return [];
      externalId = sameOriginLink(parent?.attribs["data-link"], page, /^\/v\/\d+$/);
      if (!externalId) return [];
      const fragment = "cislo-" + new URL(externalId).pathname.split("/").at(-1);
      if (parent?.attribs.id === fragment) attributionUrl += "#" + fragment;
    } else if (source === "best") {
      const parent = ancestor(card, node => node.name === "article");
      const links = parent ? elements(parent, node => node.name === "a" && (node.startIndex ?? 0) < (card.startIndex ?? 0)) : [];
      externalId = links.map(link => sameOriginLink(link.attribs.href, page, /^\/[^/]+\/[^/]+$/)).find(link => link !== null) ?? null;
      if (!externalId) return [];
      attributionUrl = externalId;
    }
    const text = displayText(card);
    if (!text || !visibleText(text)) return [];
    return [{ ordinal: index + 1, externalId, attributionUrl, text }];
  });
}
