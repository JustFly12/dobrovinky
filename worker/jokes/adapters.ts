import { elements, hasClass, hidden, isElement, parseHtml, type Element } from "../../lib/ingestion/html";
import { httpsUrl } from "../../lib/ingestion/network-policy";

export const adapters = {
  alik: { origin: "https://www.alik.cz", route: /^\/v\/kratke(?:\/[1-9]\d*)?\/?$/, entry: "/v/kratke", encoding: "utf-8", label: "Alík.cz" },
  yin: { origin: "https://vtipy.yin.cz", route: /^\/(?:pro-deti|o-zviratkach|z-pohadky|o-skole|o-pepickovi)(?:\/[1-9]\d*)?\/$/, entry: "/pro-deti/", encoding: "iso-8859-2", label: "Vtipy.yin.cz" },
  best: { origin: "https://bestvtip.cz", route: /^(?:\/|\/vtipy-o-(?:detech|zviratech))$/, entry: "/", encoding: "utf-8", label: "BestVtip.cz" },
  csvd: { origin: "https://csvd.cz", route: /^\/[a-z0-9-]+\/[a-z0-9-]+\/$/, entry: "/kategorie/deti/", encoding: "utf-8", label: "ČSVD Vtipy" },
} as const;
export type JokeAdapter = keyof typeof adapters;
export const JOKE_ADAPTER_VERSION = "joke-html-v1";
export interface ExtractedJoke {
  ordinal: number;
  externalId: string | null;
  attributionUrl: string;
  text: string;
}

export function isJokeAdapter(value: string): value is JokeAdapter {
  return Object.hasOwn(adapters, value);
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

function displayText(root: Element) {
  const pieces: string[] = [];
  const pending = [...root.children].reverse();
  let blocks = 0;
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "text") pieces.push(node.data.replace(/\s+/gu, " "));
    if (!isElement(node) || hidden(node)) continue;
    if (node.name === "br" || (node.name === "p" || node.name === "li") && blocks++ > 0) pieces.push("\n");
    for (let index = node.children.length - 1; index >= 0; index--) pending.push(node.children[index]);
  }
  return pieces.join("").split("\n").map(line => line.replace(/\s+/gu, " ").trim()).join("\n");
}

export function extractJokePage(source: JokeAdapter, pageUrl: string, body: Uint8Array): ExtractedJoke[] {
  const page = httpsUrl(pageUrl);
  if (!acceptsJokePage(source, page) || body.byteLength > 4_000_000) throw new Error("Invalid cached joke page");
  const doc = parseHtml(new TextDecoder(adapters[source].encoding, { fatal: true }).decode(body));

  if (source === "csvd") {
    const wrappers = elements(doc, node => hasClass(node, "tts_content_wrapper_1"));
    if (wrappers.length !== 1) return [];
    const paragraphs = elements(wrappers[0], node => node.name === "p" && !hidden(node) &&
      !ancestor(node, parent => parent !== wrappers[0] && hidden(parent))).map(displayText);
    while (paragraphs[0] === "") paragraphs.shift();
    while (paragraphs.at(-1) === "") paragraphs.pop();
    const text = paragraphs.join("\n");
    return text.trim() ? [{ ordinal: 1, externalId: page.href, attributionUrl: page.href, text }] : [];
  }

  const selector = source === "alik" ? "vtip-text" : source === "yin" ? "vt" : "prose-joke";
  const cards = elements(doc, node => node.name === "div" && hasClass(node, selector));
  const activeMarkup = (node: Element) => node.name === "script" || node.name === "style";
  return cards.flatMap((card, index) => {
    if (hidden(card) || ancestor(card, hidden) || elements(card, activeMarkup).length) return [];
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
    if (!text.trim()) return [];
    return [{ ordinal: index + 1, externalId, attributionUrl, text }];
  });
}
