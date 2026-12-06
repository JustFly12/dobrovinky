import type { ExtractionMedia, TextVersion } from "../db/types";
import { feedDate } from "./feed";
import { classes, elements, hasClass, hidden, isElement, parseHtml, plainText, safeText, visuallyHidden, whitespace, within } from "./html";
import type { Element } from "./html";
import { httpsUrl } from "./network-policy";
import { imageHint, normalizeArticleUrl } from "./sources";
import type { ArticleRoute } from "./sources";

export interface WholeOriginal extends TextVersion {
  sourceUrl: string;
  byline?: string;
  publishedAt?: number;
  imageCreditUrl?: string;
  figures: ExtractionMedia[];
}
type Result = { kind: "whole"; original: WholeOriginal } | { kind: "hold"; reason: string };

const blockTags = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "td", "th", "dt", "dd", "pre", "address"]);
const wrapperTags = new Set(["div", "section", "ul", "ol", "table", "tr", "tbody", "thead", "tfoot", "dl", "figure"]);
const teaser = /(?:subscribe|sign (?:in|up)|log in|become a member) to (?:continue(?: reading)?|read (?:the rest|more|this|the full))|(?:continue reading|číst dále).{0,45}(?:subscribers|subscription|logged|předplat)|(?:celý článek|pokračování).{0,45}(?:pouze pro předplatitele|po přihlášení)|article (?:is )?for subscribers only/i;
const paywallClasses = /^(?:paywall(?:[-_].*)?|article[-_]paywall|metered[-_]content|subscriber[-_]only|premium[-_]gate|locked[-_]article)$/i;
const nonArticleClasses = new Set([
  "ad", "ads", "ad-break", "advertisement", "edit-post-link", "membershipbanner", "subscribe-form-wrap", "about-delim",
  "pgs-dpg-flex", "wpforms-container", "post-tags", "share-post", "related-posts", "related_posts", "wp-block-buttons",
  "press-mentions", "newsletter-signup", "article-newsletter", "rkv-yt-link",
]);

function excluded(e: Element) {
  return hidden(e) || nonArticleClasses.has(e.attribs.id) || classes(e).some(value => nonArticleClasses.has(value));
}

function publicRadioBody(element: Element) {
  return element.name === "div" && hasClass(element, "ArtP-articleBody") &&
    !!within(element, parent => parent.name === "article" && hasClass(parent, "ArtP-mainContent"));
}

function publicRadioFigure(element: Element) {
  return element.name === "figure" && hasClass(element, "Figure") && !!within(element, publicRadioBody);
}

// A body marker must describe the article itself, independently of the publisher's hostname.
function markedBody(element: Element) {
  return (element.attribs.itemprop ?? "").split(/\s+/).includes("articleBody") ||
    [element.attribs.id, ...classes(element)].some(value => value && /^(?:article[-_]?body|articlepage-articlebody|story[-_]body)$/i.test(value)) ||
    publicRadioBody(element);
}

function discoveredFurniture(element: Element) {
  return excluded(element) || ["header", "footer", "h1"].includes(element.name) ||
    (hasClass(element, "Figure-credit-container") && !!within(element, publicRadioFigure)) ||
    classes(element).some(value => /^(?:Enhancement|AudioEnhancement|byline|social-share|related-articles|article-tools)$/i.test(value) ||
      /(?:^|[-_])(?:ad|ads|advertisement)(?:$|[-_])/.test(value));
}

function ktarFurniture(element: Element, url: URL) {
  if (!within(element, parent => hasClass(parent, "story_body"))) return false;
  if (hasClass(element, "related-row")) return true;
  if (element.name !== "p") return false;
  return elements(element, node => node.name === "a" &&
    attrUrl(node.attribs.href, url) === "https://ktar.com/newsletters/" &&
    firstText(node) === "Subscribe to the KTAR Daily Connect newsletter").length > 0;
}

const continuationNotice = /(?:unlock|(?:create|register for) (?:a |an )?(?:free )?account to (?:access|read|unlock)) (?:the |this )?(?:full|rest of (?:this|the)) (?:story|article|report)|(?:continue(?: reading)? (?:on |to )?(?:the )?(?:next page|page \d+)|read (?:the )?(?:rest|remainder) (?:of (?:this|the) (?:story|article))?\s*(?:on|at))/i;

function accessNotice(region: Element) {
  // Notices can be outside the body marker, including in an aside or a button.
  const text = plainText(region, node => visuallyHidden(node) ||
    (hidden(node) && !["aside", "nav", "form", "button"].includes(node.name)));
  return teaser.test(text) || continuationNotice.test(text) ||
    /(?:článek pokračuje|pokračování článku) na (?:další|druhé) straně|(?:přihlaste se|předplaťte si).{0,55}(?:celý článek|celého článku)/i.test(text);
}

function pageIdentity(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "@id" in value && typeof value["@id"] === "string") return value["@id"];
}

function sciencePost(element: Element) {
  return element.name === "article" && /^post-\d+$/.test(element.attribs.id ?? "") &&
    hasClass(element, "entry") && hasClass(element, "type-post") && hasClass(element, "status-publish") &&
    element.parent && isElement(element.parent) && element.parent.name === "main";
}

function scienceBody(element: Element) {
  return element.name === "div" && hasClass(element, "entry-content") &&
    element.parent && isElement(element.parent) && sciencePost(element.parent);
}

function rootMatches(element: Element, id: string): boolean {
  switch (id) {
    case "sciencemag-cz": return !!scienceBody(element) || (hasClass(element, "entry") && within(element, e => e.attribs.id === "the-post"));
    case "mit-news": return hasClass(element, "paragraph--type--content-block-text");
    case "upworthy": return hasClass(element, "entry-content") && hasClass(element, "wp-block-post-content");
    case "reasons-to-be-cheerful": return hasClass(element, "article-text");
    case "the-optimist-daily": return hasClass(element, "entry-content") && within(element, e => hasClass(e, "single-post-details"));
    default: return false;
  }
}

function attrUrl(value: string | undefined, base: URL) {
  if (!value) return undefined;
  try { return httpsUrl(value, base).href; } catch { return undefined; }
}

function clean(value?: string): string | undefined {
  const text = value ? whitespace(value) : undefined;
  return text || undefined;
}

function closed(element: Element, html: string) {
  const end = element.endIndex;
  if (end === undefined || end === null) return false;
  return html.slice(Math.max(0, end - element.name.length - 14), end + 1).toLowerCase()
    .match(/<\/([a-z0-9-]+)\s*>$/)?.[1] === element.name;
}

function schemaData(nodes: Element[]) {
  const articles: Record<string, unknown>[] = [];
  for (const node of nodes.filter(e => e.name === "script" && e.attribs.type === "application/ld+json").slice(0, 32)) {
    const text = node.children.find(n => n.type === "text")?.data;
    if (!text || text.length > 512_000) continue;
    try {
      const pending: unknown[] = [JSON.parse(text)];
      for (let index = 0; index < pending.length && index < 2048; index++) {
        const value = pending[index];
        if (!value || typeof value !== "object") continue;
        if (Array.isArray(value)) {
          pending.push(...value.slice(0, 512));
          continue;
        }
        const item = value as Record<string, unknown>;
        if ([item["@type"]].flat().some(type => typeof type === "string" &&
          /^(?:(?:https?:\/\/schema\.org\/)?)(?:Article|NewsArticle|BlogPosting|WebPageElement|ReportageNewsArticle)$/.test(type))) {
          articles.push(item);
        }
        for (const child of [item["@graph"], item.hasPart, item.mainEntity]) if (child) pending.push(child);
      }
    } catch { /* Optional publisher metadata cannot supply article text. */ }
  }
  return articles;
}

function isPaywall(nodes: Element[], schemas: Record<string, unknown>[]) {
  return nodes.some(node =>
    !hidden(node) && !within(node, hidden) && (classes(node).some(name => paywallClasses.test(name)) ||
      paywallClasses.test(node.attribs.id ?? "") || node.attribs["data-paywall"] === "true") ||
    (node.attribs.itemprop === "isAccessibleForFree" && /^(?:false|0)$/i.test(node.attribs.content ?? ""))) ||
    schemas.some(schema => schema.isAccessibleForFree === false || schema.isAccessibleForFree === 0 ||
      (typeof schema.isAccessibleForFree === "string" && /^(?:false|0)$/i.test(schema.isAccessibleForFree)));
}

function subscriberForm(nodes: Element[], roots: Element[]) {
  const region = new Set(roots);
  for (const root of roots) {
    if (root.parent && isElement(root.parent) && root.parent.name !== "body") region.add(root.parent);
    within(root, parent => {
      if (parent.name !== "article") return false;
      region.add(parent);
      return true;
    });
  }
  // Forms and buttons are excluded from the extracted text, but their visible access notices count.
  const inaccessible = (node: Element) => node.name === "form" || node.name === "button" ? visuallyHidden(node) : hidden(node);
  return nodes.some(node => (node.name === "form" || node.name === "button") && !inaccessible(node) &&
    !within(node, inaccessible) && within(node, parent => region.has(parent)) && teaser.test(plainText(node, inaccessible)));
}

type Content = { paragraphs: string[]; captions: string[]; inline: Element[]; incomplete: boolean };
function contentOf(roots: Element[], omit = excluded): Content {
  const paragraphs: string[] = [];
  const captions: string[] = [];
  const inline: Element[] = [];
  const pending: Array<Element | string> = [...roots].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    if (typeof node === "string") { paragraphs.push(node); continue; }
    if (omit(node)) continue;
    if (node.name === "figure") inline.push(node);
    if (node.name === "figcaption" || hasClass(node, "wp-caption-text")) {
      const text = plainText(node, omit);
      if (text) captions.push(text);
      continue;
    }
    if (node.name === "img") continue;
    if (node.name === "div" && node.attribs.style?.includes("font-family") &&
        node.children.some(child => isElement(child) && child.name === "a" &&
          /^https:\/\/soundcloud\.com\//.test(child.attribs.href ?? ""))) {
      const label = plainText(node, omit);
      if (label) captions.push(label);
      continue;
    }
    const childBlocks = node.children.some(child => isElement(child) && !omit(child) &&
      (blockTags.has(child.name) || wrapperTags.has(child.name)));
    if (blockTags.has(node.name) && !childBlocks) {
      const line = plainText(node, omit);
      if (line) paragraphs.push(line);
      continue;
    }
    // Preserve visible prose in otherwise unmarked containers and mixed content around nested blocks.
    const children: Array<Element | string> = [];
    let text = "";
    const flush = () => {
      const line = whitespace(text);
      if (line) {
        children.push(line);
        text = "";
      }
    };
    for (const child of node.children) {
      if (child.type === "text") text += child.data;
      else if (isElement(child) && !omit(child)) {
        if (child.name === "img" || child.name === "figcaption" || blockTags.has(child.name) ||
            wrapperTags.has(child.name) || hasClass(child, "wp-caption-text")) {
          flush();
          children.push(child);
        } else if (child.name === "br") text += " ";
        else {
          // Inline markup contributes its visible text only.
          const value = plainText(child, omit);
          if (value && (child.name === "a" || child.name === "span" || child.name === "em" ||
              child.name === "i" || child.name === "b" || child.name === "strong" || child.name === "small")) text += value;
          else if (value) {
            flush();
            children.push(child);
          }
        }
      }
    }
    flush();
    for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
  }
  const incomplete = paragraphs.some(text => teaser.test(text) || text.length > 20_000) ||
    captions.some(text => text.length > 8192) || captions.length > 250 || paragraphs.length > 1000;
  return { paragraphs, captions, inline, incomplete };
}

function firstClass(nodes: Element[], name: string) {
  return nodes.find(element => hasClass(element, name));
}

function firstText(node?: Element) {
  return node ? clean(plainText(node, excluded)) : undefined;
}

const docReleasePath = /^\/news\/media-releases\/\d{4}-media-releases\/[a-z0-9-]+\/$/;
const englishMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const emailAddress = /\b[\w.+-]{1,64}@[\w.-]{1,253}\.[a-z]{2,}\b/i;

function docReleaseDate(text: string | undefined) {
  const date = text?.match(/^Date: (\d{1,2}) ([A-Za-z]+) (\d{4})$/);
  if (!date) return undefined;
  return englishDateOnly(date[3], date[2], date[1]);
}

function englishDateOnly(year: string, monthName: string, day: string) {
  const month = englishMonths.indexOf(monthName) + 1;
  if (!month) return undefined;
  // Store the stated calendar day using the same UTC date-only convention as feeds.
  const iso = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
  const at = feedDate(iso);
  return at !== undefined && new Date(at).toISOString().slice(0, 10) === iso ? at : undefined;
}

function visibleChildren(node: Element) {
  return node.children.filter(isElement).filter(child => !excluded(child));
}

function onlyDocChild(node: Element | undefined) {
  if (!node || node.children.some(child => child.type === "text" && whitespace(child.data))) return undefined;
  const children = visibleChildren(node);
  return children.length === 1 ? children[0] : undefined;
}

function docPromotion(node: Element, url: URL) {
  if (node.name === "div") {
    const tileBlock = onlyDocChild(node);
    const tileContents = onlyDocChild(tileBlock);
    return tileBlock && hasClass(tileBlock, "abntileblock") && onlyDocChild(tileContents)?.name === "abn-page-tile";
  }
  const link = onlyDocChild(node);
  return node.name === "p" && link?.name === "a" &&
    attrUrl(link.attribs.href, url)?.startsWith("https://nznaturefund.org/projects/");
}

function docRelease(raw: string, url: URL, html: Element | undefined, nodes: Element[], visible: Element[]) {
  const titles = nodes.filter(node => node.name === "doc-page-title" && node.attribs.id === "main-heading");
  const intros = nodes.filter(node => node.name === "doc-introduction-text");
  const boxes = nodes.filter(node => node.name === "doc-content-box" && node.attribs.type === "main-content");
  const mains = visible.filter(node => node.name === "main");
  if (titles.length !== 1 || intros.length !== 1 || boxes.length !== 1 || mains.length !== 1) return undefined;
  const [title] = titles;
  const [intro] = intros;
  const [box] = boxes;
  const [main] = mains;
  const bodies = nodes.filter(node => node.name === "div" && hasClass(node, "pagedoc"));
  if (bodies.length !== 1) return undefined;
  const [root] = bodies;
  if (onlyDocChild(box) !== root || ![title, intro, box, root, main].every(node => visible.includes(node) && closed(node, raw)) ||
      ![intro, box].every(node => within(node, parent => parent === main)) ||
      visible.some(node => node !== root && (markedBody(node) || ["article", "h1"].includes(node.name)))) return undefined;

  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const og = (property: string) => {
    const matches = head && nodes.filter(node => node.parent === head && node.name === "meta" && node.attribs.property === property);
    return matches?.length === 1 ? clean(matches[0].attribs.content) : undefined;
  };
  const headline = firstText(title);
  const perex = firstText(intro);
  const ogUrl = og("og:url");
  if (!headline || headline !== og("og:title") || !perex || perex !== og("og:description") || !ogUrl) return undefined;

  const blocks = visibleChildren(root);
  const [metadata] = blocks;
  if (metadata?.name !== "p" || !closed(metadata, raw)) return undefined;
  const labels = visibleChildren(metadata);
  if (labels.length < 1 || labels.length > 2 || labels.length !== metadata.children.filter(isElement).length ||
      labels.some(node => node.name !== "span" || !closed(node, raw) || node.children.some(child => child.type !== "text")) ||
      metadata.children.some(node => node.type === "text" && whitespace(node.data))) return undefined;
  const [date, source] = labels;
  const publishedAt = docReleaseDate(firstText(date));
  const byline = source && firstText(source)?.match(/^Source: (.+)$/)?.[1];
  if (publishedAt === undefined || (source && (!byline || emailAddress.test(byline)))) return undefined;
  const metadataLabel = /^(?:Date|Source):/i;
  const competingMetadata = root.children.filter(isElement).some(node =>
    node !== metadata && node.name === "p" &&
    (metadataLabel.test(firstText(node) ?? "") || metadataLabel.test(plainText(node, () => false))));
  if (competingMetadata) return undefined;

  const contacts = blocks.filter(node => node.name === "h2" && firstText(node) === "Contact");
  if (contacts.length !== 1 || !closed(contacts[0], raw)) return undefined;
  const boundary = blocks.indexOf(contacts[0]);
  const enquiries = blocks[boundary + 1];
  if (boundary !== blocks.length - 2 || enquiries?.name !== "div" || !closed(enquiries, raw) ||
      firstText(elements(enquiries, node => node.name === "p" && !excluded(node) && !within(node, excluded))[0]) !==
        "For media enquiries contact:") return undefined;
  const omit = new Set([metadata, ...blocks.slice(boundary)]);
  for (const block of blocks.slice(1, boundary)) {
    if (!closed(block, raw)) return undefined;
    if (docPromotion(block, url)) omit.add(block);
    else if (!["p", "h2", "h3", "h4"].includes(block.name) || emailAddress.test(firstText(block) ?? "") ||
        elements(block, node => node.name === "a" && /^mailto:/i.test(node.attribs.href ?? "") &&
          !excluded(node) && !within(node, excluded)).length) return undefined;
  }
  if (root.children.some(node => node.type === "text" && whitespace(node.data))) return undefined;
  return { headline, perex, byline, publishedAt, root, omit, ogUrl };
}

const npsReleasePath = /^\/[a-z]{4}\/learn\/news\/[a-z0-9-]+\.htm$/;

function npsRelease(raw: string, html: Element | undefined, nodes: Element[], visible: Element[]) {
  const bodies = visible.filter(node => node.name === "div" && hasClass(node, "nps-news-release__body"));
  if (bodies.length !== 1) return undefined;
  const [root] = bodies;
  const column = visible.find(node => hasClass(node, "ColumnMain") && within(root, parent => parent === node));
  if (!column || !closed(column, raw) || !closed(root, raw) ||
      root.children.some(node => node.type === "text" && whitespace(node.data))) return undefined;
  const inside = visible.filter(node => within(node, parent => parent === column));
  const titles = inside.filter(node => node.name === "h1");
  if (titles.length !== 1 || !hasClass(titles[0], "page-title") ||
      visible.some(node => node !== titles[0] && node.name === "h1" || node !== root && markedBody(node)) ||
      !inside.some(node => node.name === "h2" && hasClass(node, "super-header") && firstText(node) === "News Release")) return undefined;
  const identities = nodes.filter(node => node.name === "meta" &&
    [node.attribs.property, node.attribs.name, node.attribs.itemprop].includes("og:url"));
  const [identity] = identities;
  if (identities.length !== 1 || identity.attribs.property !== "og:url" ||
      !identity.parent || !isElement(identity.parent) || identity.parent.name !== "head" ||
      identity.parent.parent !== html || !clean(identity.attribs.content)) return undefined;

  const blocks = visibleChildren(root);
  if (blocks.some(node => node.name !== "p" || !closed(node, raw))) return undefined;
  const boundary = blocks.findIndex(node => firstText(node) === "-FWS & NPS-");
  if (boundary < 3 || boundary !== blocks.length - 4) return undefined;
  const [fws, nps, rss] = blocks.slice(boundary + 1).map(firstText);
  if (!fws?.startsWith("The U.S. Fish and Wildlife Service works with others ") ||
      !nps?.startsWith("About the National Park Service.") || rss !== "RSS Feed | What is RSS?") return undefined;
  const metadata = firstText(blocks[0])?.match(/^News Release Date: ([A-Za-z]+) (\d{1,2}), (\d{4}) Contact: U\.S\. Fish & Wildlife Service Contact: National Park Service$/);
  const publishedAt = metadata && docReleaseDate(`Date: ${metadata[2]} ${metadata[1]} ${metadata[3]}`);
  const headline = firstText(titles[0]);
  const perex = firstText(blocks[1]);
  if (!headline || !perex || publishedAt === undefined) return undefined;
  const adjacentMedia = inside.filter(node => hasClass(node, "ArticleTextGroup"));
  const adjacentContent = contentOf(adjacentMedia, discoveredFurniture);
  if (adjacentContent.incomplete || adjacentContent.paragraphs.length ||
      inside.some(node => ["p", "blockquote"].includes(node.name) &&
        !within(node, parent => parent === root || parent.name === "figcaption"))) return undefined;
  const inline = inside.filter(node => node.name === "figure" && closed(node, raw) &&
    (hasClass(node, "nps-news-release__image") || adjacentContent.inline.includes(node)));
  return { headline, perex, publishedAt, byline: "U.S. Fish & Wildlife Service and National Park Service",
    root, omit: new Set([blocks[0], ...blocks.slice(boundary)]), inline };
}

const leicesterArticlePath = /^\/news-articles\/\d{4}\/[a-z]+\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const leicesterInlineTags = new Set(["a", "span", "em", "i", "strong", "b"]);
const englishWeekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function leicesterDate(text: string | undefined, stamp: unknown, url: URL) {
  const date = text?.match(/^Published on ([A-Za-z]+), ([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  const time = typeof stamp === "string" && stamp.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (?:[1-9]|1[0-2]):[0-5]\d:[0-5]\d (?:AM|PM)$/);
  if (!date || !time) return undefined;
  const [, weekday, month, day, year] = date;
  if (Number(time[1]) !== englishMonths.indexOf(month) + 1 || Number(time[2]) !== Number(day) || time[3] !== year ||
      !url.pathname.startsWith("/news-articles/" + year + "/" + month.toLowerCase() + "/")) return undefined;
  const publishedAt = englishDateOnly(year, month, day);
  return publishedAt !== undefined && englishWeekdays[new Date(publishedAt).getUTCDay()] === weekday ? publishedAt : undefined;
}

function leicesterSchema(script: Element, url: URL, headline: string) {
  const text = script.children.find(node => node.type === "text")?.data;
  if (!text || text.length > 512_000) return undefined;
  try {
    // Leicester emits literal line breaks in JSON strings and encodes the narrative's HTML entities twice.
    const schema = JSON.parse(text.replace(/"(?:\\[\s\S]|[^"\\])*"/g, value => value.replace(/\r\n|\r|\n/g, "\\n"))) as Record<string, unknown>;
    if (schema["@type"] !== "Article" || schema.headline !== headline || pageIdentity(schema.mainEntityOfPage) !== url.href ||
        [schema.url, schema["@id"]].some(identity => identity !== undefined && pageIdentity(identity) !== url.href) ||
        (schema.isAccessibleForFree !== undefined && schema.isAccessibleForFree !== true) ||
        ["@graph", "hasPart", "mainEntity"].some(property => property in schema) ||
        typeof schema.articleBody !== "string") return undefined;
    const decodeText = (value: string) => safeText(value.replaceAll("<", "&lt;"));
    const structured = schema.articleBody.split(/\r\n|\r|\n/).map(line => decodeText(decodeText(line))).filter(Boolean);
    return { schema, structured };
  } catch { return undefined; }
}

function leicesterRelease(raw: string, url: URL, html: Element | undefined, nodes: Element[], visible: Element[]) {
  const mains = visible.filter(node => node.name === "main");
  if (mains.length !== 1) return undefined;
  const [main] = mains;
  const inside = visible.filter(node => within(node, parent => parent === main));
  const bodies = inside.filter(node => node.name === "div" && hasClass(node, "content"));
  if (bodies.length !== 1) return undefined;
  const [root] = bodies;
  const column = root.parent;
  if (!column || !isElement(column) || column.name !== "div" ||
      !hasClass(column, "col-12") || !hasClass(column, "col-lg-9") ||
      ![main, column, root].every(node => closed(node, raw)) ||
      [column, root].some(node => node.children.some(child => child.type === "text" && whitespace(child.data)))) return undefined;

  const parts = visibleChildren(column).filter(node => node.name !== "img" || !hasClass(node, "featured-image"));
  const [title, metadata, body, divider, relatedTitle, relatedRow] = parts;
  const isRow = (node: Element) => node.name === "div" && hasClass(node, "row");
  if (parts.length !== 6 || body !== root || title.name !== "h1" || title.attribs.id !== "skiplinks" ||
      !isRow(metadata) || divider.name !== "div" || !hasClass(divider, "divider") || firstText(divider) ||
      relatedTitle.name !== "h2" || !hasClass(relatedTitle, "related-news__title") ||
      firstText(relatedTitle) !== "Read something else..." || !isRow(relatedRow) ||
      ![title, metadata, divider, relatedTitle, relatedRow].every(node => closed(node, raw)) ||
      visible.some(node => node !== title && node.name === "h1" ||
        node.name === "article" || node !== root && markedBody(node))) return undefined;
  const [relatedList] = visibleChildren(relatedRow);
  if (visibleChildren(relatedRow).length !== 1 || relatedList.name !== "ul" ||
      !hasClass(relatedList, "news-item__list") || !closed(relatedList, raw) ||
      relatedRow.children.some(child => child.type === "text" && whitespace(child.data))) return undefined;

  const metaParagraphs = inside.filter(node => node.name === "p" && within(node, parent => parent === metadata));
  const [date, readTime] = metaParagraphs;
  if (metaParagraphs.length !== 2 || ![date, readTime].every(node => closed(node, raw)) ||
      !/^\d+ minute read$/.test(firstText(readTime) ?? "")) return undefined;
  const blocks = root.children.filter(isElement);
  if (blocks.some(node => node.name !== "p" || excluded(node) || !closed(node, raw)) ||
      inside.some(node => within(node, parent => parent === root) && node.parent !== root &&
        (!leicesterInlineTags.has(node.name) || !closed(node, raw)))) return undefined;
  const [lead] = blocks[0]?.children.filter(isElement) ?? [];
  const perex = firstText(blocks[0]);
  const headline = firstText(title);
  if (!headline || !perex || lead?.name !== "span" || !hasClass(lead, "lead") || firstText(lead) !== perex) return undefined;

  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const og = (property: string) => {
    const matches = nodes.filter(node => node.name === "meta" &&
      [node.attribs.property, node.attribs.name, node.attribs.itemprop].includes(property));
    const [match] = matches;
    return matches.length === 1 && match.parent === head && match.attribs.property === property ? clean(match.attribs.content) : undefined;
  };
  const canonical = nodes.filter(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  const scripts = nodes.filter(node => node.name === "script" && node.attribs.type === "application/ld+json");
  if (!head || canonical.length !== 1 || canonical[0].parent !== head || canonical[0].attribs.href !== url.href ||
      og("og:url") !== url.href || og("og:title") !== headline || scripts.length !== 1 || scripts[0].parent !== head) return undefined;
  const structured = leicesterSchema(scripts[0], url, headline);
  if (!structured) return undefined;
  const publishedAt = leicesterDate(firstText(date), structured.schema.datePublished, url);
  if (publishedAt === undefined) return undefined;
  return { headline, perex, publishedAt, root, byline: undefined, omit: new Set<Element>(), ...structured };
}

function authorList(author: unknown) {
  const values = Array.isArray(author) ? author : [author];
  const names = values.flatMap(value => {
    const name = typeof value === "string" ? value : value && typeof value === "object" ? value.name : undefined;
    return typeof name === "string" && clean(name) ? [whitespace(name)] : [];
  });
  return names.length ? names.join(", ") : undefined;
}

function creditLabel(text?: string) {
  return clean(text?.replace(/^(?:photo credits?|credits?|image|foto|zdroj)\s*:\s*/i, "").replace(/^image:\s*/i, ""));
}

function candidates(nodes: Element[], inline: Element[], url: URL, route: ArticleRoute, metaImage?: string): ExtractionMedia[] {
  const figures: ExtractionMedia[] = [];
  const add = (image: ExtractionMedia) => {
    if (figures.length < 40 && !figures.some(other => other.url === image.url &&
      (other.url || other.caption === image.caption))) figures.push(image);
  };
  const extractImage = (e?: Element) => {
    if (!e) return undefined;
    return [e.attribs["data-src"], e.attribs["data-lazy-src"], e.attribs.src]
      .map(candidate => imageHint(candidate, url, route)).find(Boolean);
  };
  const figure = (root: Element | undefined, lead: boolean, fallback?: string) => {
    if (!root) return;
    const descendants = elements(root, node => !excluded(node) && !within(node, excluded));
    const img = descendants.find(node => node.name === "img");
    const imageUrl = extractImage(img) ?? fallback;
    const captionNode = descendants.find(node => node.name === "figcaption" || hasClass(node, "wp-caption-text"));
    const specificCaption = firstText(firstClass(descendants, "caption"));
    const caption = specificCaption ?? firstText(captionNode);
    const citedCredit = captionNode && "kind" in route && elements(captionNode, node =>
      node.name === "cite" && !excluded(node) && !within(node, excluded))[0];
    const radioCredit = "kind" in route && publicRadioFigure(root) ? firstClass(descendants, "Figure-credit") : undefined;
    const creditNode = firstClass(descendants, "credits") ?? firstClass(descendants, "image-credit") ?? radioCredit ?? (citedCredit || undefined);
    const credit = creditLabel(firstText(creditNode)) ?? creditLabel(caption?.match(/(?:photo(?: credit)?|credit|foto|zdroj)\s*:\s*(.*)$/i)?.[1]);
    const links = creditNode ? elements(creditNode, node => node.name === "a") : [];
    const creditUrls = [...new Set(links.flatMap(link => attrUrl(link.attribs.href, url) ?? []))].slice(0, 10);
    if (imageUrl || caption) add({ url: imageUrl, caption, credit, creditUrl: creditUrls.length === 1 ? creditUrls[0] : undefined,
      creditUrls: creditUrls.length > 1 ? creditUrls : undefined, alt: clean(img?.attribs.alt), lead });
  };
  switch ("kind" in route ? "discovered" : route.source.id) {
    case "sciencemag-cz": {
      const currentBody = nodes.find(scienceBody);
      if (currentBody) {
        const lead = nodes.find(node => node.parent === currentBody.parent && node.name === "figure" && hasClass(node, "entry-thumb"));
        if (lead) {
          const caption = firstText(elements(lead, node => node.name === "figcaption" && !within(node, excluded) && !excluded(node))[0]);
          const credit = clean(caption?.match(/(?:\bkredit\s*:|©|\(c\))\s*(.+)$/i)?.[1]);
          const img = elements(lead, node => node.name === "img" && !within(node, excluded) && !excluded(node))[0];
          const asset = extractImage(img);
          if (asset) add({ url: asset, credit, caption, alt: clean(img?.attribs.alt), lead: true });
        }
        break;
      }
      const root = firstClass(nodes, "single-post-thumb");
      const credit = creditLabel(firstText(firstClass(nodes, "single-post-caption")));
      const img = root && elements(root, e => e.name === "img")[0];
      const asset = metaImage ?? extractImage(img);
      if (asset) add({ url: asset, credit, alt: clean(img?.attribs.alt), lead: true });
      break;
    }
    case "mit-news": {
      const files = nodes.filter(node => hasClass(node, "news-article--media--image--file"));
      files.slice(0, 20).forEach((file, index) => {
        const image = elements(file, node => node.name === "img")[0];
        const parent = file.parent && isElement(file.parent) ? file.parent : file;
        const group = elements(parent, () => true);
        const caption = firstText(firstClass(group, "news-article--media--image--caption"))?.replace(/^caption:\s*/i, "");
        const credit = creditLabel(firstText(firstClass(group, "news-article--media--image--credits")));
        const asset = extractImage(image) ?? (index === 0 ? metaImage : undefined);
        if (asset || caption) add({ url: asset, caption, credit, alt: clean(image?.attribs.alt), lead: index === 0 });
      });
      break;
    }
    case "upworthy":
      figure(firstClass(nodes, "wp-block-post-featured-image"), true, metaImage);
      break;
    case "reasons-to-be-cheerful": {
      const lead = firstClass(nodes, "article-img");
      const background = lead?.attribs.style?.match(/url\((?:["'])?([^'")]+)(?:["'])?\)/)?.[1];
      const asset = imageHint(background, url, route) ?? metaImage;
      const credit = creditLabel(firstText(firstClass(nodes, "image-credit")));
      if (asset) add({ url: asset, credit, lead: true });
      break;
    }
    case "the-optimist-daily": {
      const root = firstClass(nodes, "banner-single-post");
      const inner = root && elements(root, () => true) || [];
      const label = firstText(firstClass(inner, "post-date"));
      const altLabel = label?.match(/^Image alt text:\s*(.+)$/i)?.[1];
      const credit = altLabel ? undefined : creditLabel(label);
      const img = inner.find(node => node.name === "img");
      const asset = extractImage(img) ?? metaImage;
      if (asset) add({ url: asset, credit, alt: clean(img?.attribs.alt) ?? altLabel, lead: true });
      break;
    }
  }
  if ("kind" in route) {
    for (const item of inline) {
      const img = elements(item, node => node.name === "img" && !excluded(node) && !within(node, excluded))[0];
      figure(item, !!metaImage && extractImage(img) === metaImage);
    }
  }
  if (!figures.some(image => image.lead && image.url) && metaImage) add({ url: metaImage, lead: true });
  if (!("kind" in route)) for (const item of inline) figure(item, false);
  return figures;
}

export function extractArticle(
  bytes: Buffer, url: URL, route: ArticleRoute, fallback?: { publishedAt?: number },
): Result {
  const hold = (reason: string): Result => ({ kind: "hold", reason });
  let raw: string;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return hold("html-encoding"); }
  if (!normalizeArticleUrl(url.href, route)) return hold("article-route");
  const id = "kind" in route ? "discovered" : route.source.id;
  const discovered = id === "discovered";
  const doc = parseHtml(raw);
  let nodes: Element[];
  try { nodes = elements(doc, () => true); } catch { return hold("article-structure"); }
  const html = nodes.find(e => e.name === "html");
  const meta = (name: string) => nodes.find(e => e.name === "meta" &&
    (e.attribs.name === name || e.attribs.property === name || e.attribs.itemprop === name))?.attribs.content;
  const schemas = schemaData(nodes);
  if (isPaywall(nodes, schemas)) return hold("paywall");
  const visible = nodes.filter(e => !excluded(e) && !within(e, excluded));
  const headlines = visible.filter(node => node.name === "h1");
  const docTemplate = discovered && url.origin === "https://www.doc.govt.nz" && docReleasePath.test(url.pathname) &&
    nodes.some(node => node.name === "doc-page-title" || node.name === "doc-content-box");
  const npsTemplate = discovered && url.origin === "https://www.nps.gov" && npsReleasePath.test(url.pathname) &&
    nodes.some(node => hasClass(node, "nps-news-release__body"));
  const nps = npsTemplate ? npsRelease(raw, html, nodes, visible) : undefined;
  const docReleaseBody = docTemplate ? docRelease(raw, url, html, nodes, visible) : undefined;
  const leicesterTemplate = discovered && url.origin === "https://news.leicester.gov.uk" && leicesterArticlePath.test(url.pathname);
  const leicester = leicesterTemplate ? leicesterRelease(raw, url, html, nodes, visible) : undefined;
  const release = nps ?? docReleaseBody ?? leicester;
  if ((docTemplate || npsTemplate || leicesterTemplate) && !release) return hold("article-template");
  const newScienceBody = id === "sciencemag-cz" ? visible.find(scienceBody) : undefined;
  const titleNode = newScienceBody
    ? headlines.find(node => within(node, parent => parent === newScienceBody.parent))
    : headlines[0];
  const headline = release?.headline ?? firstText(titleNode) ?? clean(meta("og:title"));
  const articleSchemas = leicester ? [leicester.schema]
    : schemas.filter(schema => typeof schema.headline === "string" && clean(schema.headline) === headline);
  const marked = release ? [release.root] : discovered ? visible.filter(markedBody) : [];
  const roots = discovered
    ? (marked.length ? marked : visible.filter(node => node.name === "article"))
    : visible.filter(e => rootMatches(e, id));
  if (roots.length === 0) return hold("article-template");
  if (newScienceBody?.parent && isElement(newScienceBody.parent)) {
    const post = newScienceBody.parent;
    if (accessNotice(post) || elements(post, node => node.name === "a" &&
        !visuallyHidden(node) && !within(node, visuallyHidden) &&
        (hasClass(node, "post-page-numbers") || within(node, parent => hasClass(parent, "page-links")))).length) {
      return hold("partial-extraction");
    }
  }
  if (subscriberForm(nodes, roots)) return hold("paywall");
  if (!html || !closed(html, raw) || roots.some(root => !closed(root, raw)) ||
      (id !== "mit-news" && roots.length !== 1) ||
      roots.some(root => within(root, p => roots.includes(p)))) return hold("partial-extraction");
  if ((id === "reasons-to-be-cheerful" && hasClass(roots[0], "article-text-replace")) ||
      (id === "the-optimist-daily" && /\/podcast-(?:transcript|episode)/i.test(url.pathname))) return hold("article-variant");
  const canonicals = nodes.filter(e => e.name === "link" && e.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  const canonical = canonicals[0]?.attribs.href;
  const actual = normalizeArticleUrl(url.href, route)!;
  if (canonicals.some(e => !e.attribs.href || normalizeArticleUrl(e.attribs.href, route, url)?.href !== actual.href)) {
    return hold("article-canonical");
  }
  const language = clean(html.attribs.lang)?.split("-")[0].toLowerCase();
  if (!language || language === "und" || !/^[a-z]{2,3}$/.test(language) ||
      (!("kind" in route) && language !== route.source.language)) return hold("article-language");
  const ogUrl = docReleaseBody?.ogUrl ?? meta("og:url");
  if (discovered && (!headline || (!release && headlines.length !== 1) || (!canonical && !ogUrl) ||
      (ogUrl && normalizeArticleUrl(ogUrl, route, url)?.href !== actual.href))) return hold("article-metadata");

  if (discovered) {
    const ogType = clean(meta("og:type"))?.toLowerCase();
    if (ogType && !["article", "website", "newsarticle"].includes(ogType)) return hold("article-variant");
    const identities = articleSchemas.flatMap(schema => [schema.url, schema.mainEntityOfPage, schema["@id"]]);
    if (identities.map(pageIdentity).some(identity => identity && normalizeArticleUrl(identity, route, url)?.href !== actual.href)) {
      return hold("article-canonical");
    }
    if (accessNotice(html)) return hold("partial-extraction");
  }
  const omitDiscovered = release ? (node: Element) => discoveredFurniture(node) || release.omit.has(node)
    : url.hostname === "ktar.com"
    ? (node: Element) => discoveredFurniture(node) || ktarFurniture(node, url)
    : discoveredFurniture;
  const body = contentOf(roots, discovered ? omitDiscovered : excluded);
  if (body.incomplete) return hold("partial-extraction");
  if (discovered && url.hostname === "www.klcc.org" && publicRadioBody(roots[0]) &&
      /^Copyright \d{4}, KLCC\.$/.test(body.paragraphs.at(-1) ?? "")) body.paragraphs.pop();
  const paragraphs = id === "the-optimist-daily"
    ? body.paragraphs.filter(text => !/^BY THE OPTIMIST DAILY EDITORIAL TEAM$/i.test(text) &&
      !/^Did this solution stand out\? Share it with a friend or support our mission by becoming an Emissary\.$/i.test(text))
    : body.paragraphs;
  if (paragraphs.filter(p => p.length >= 50).length < 2 || paragraphs.join(" ").length < 300) return hold("article-too-short");
  if (discovered) {
    if (leicester && (leicester.perex !== paragraphs[0] || leicester.structured.length !== paragraphs.length ||
        leicester.structured.some((line, index) => line !== paragraphs[index]))) return hold("partial-extraction");
    const structured = leicester ? []
      : articleSchemas.flatMap(schema => typeof schema.articleBody === "string" ? [whitespace(schema.articleBody)] : []);
    if (structured.some(text => text !== paragraphs.join(" "))) return hold("partial-extraction");
    const counts = articleSchemas.flatMap(({ wordCount }) => {
      if (typeof wordCount !== "number" && typeof wordCount !== "string") return [];
      const count = Number(wordCount);
      return Number.isSafeInteger(count) && count > 0 ? [count] : [];
    });
    if (!marked.length && !structured.length && !counts.length) return hold("partial-extraction");
    const words = paragraphs.join(" ").split(/\s+/).length;
    if (counts.some(count => Math.abs(words - count) > Math.max(3, count * 0.1))) return hold("partial-extraction");
    if (nodes.some(e => (e.name === "link" || e.name === "a") && e.attribs.rel?.toLowerCase().split(/\s+/).includes("next"))) return hold("partial-extraction");
  }
  const declaredLength = schemas.map(s => typeof s.wordCount === "number" ? s.wordCount : 0).reduce((max, count) => Math.max(max, count), 0);
  if (declaredLength > 0 && paragraphs.join(" ").split(/\s+/).length < 0.82 * declaredLength) return hold("partial-extraction");

  const perexClass = id === "mit-news" ? "news-article--dek" : id === "reasons-to-be-cheerful" ? "subcaption" : "";
  const perex = release?.perex ?? firstText(firstClass(visible, perexClass || "article-dek")) ?? paragraphs.find(p => p.length >= 50);
  if (!headline || headline.length > 2048 || !perex || perex.length > 8192) return hold("article-metadata");
  const byline = release ? release.byline : clean(meta("author")) ?? firstText(visible.find(e => e.attribs.rel === "author")) ??
    firstText(firstClass(visible, "news-article--author")) ??
    (discovered ? articleSchemas.map(schema => authorList(schema.author)).find(Boolean) : undefined);
  const schemaDates = discovered ? articleSchemas.flatMap(schema => typeof schema.datePublished === "string" ? [schema.datePublished] : []) : [];
  const dates = [meta("article:published_time"), meta("datePublished"), ...schemaDates, visible.find(e => e.name === "time")?.attribs.datetime];
  const publishedAt = release?.publishedAt ?? dates.map(feedDate).find(at => at !== undefined) ?? fallback?.publishedAt;
  const figures = candidates(visible, [...body.inline, ...(nps?.inline ?? [])], url, route, imageHint(meta("og:image"), url, route));
  const captions = [...new Set([...body.captions, ...figures.flatMap(image => image.caption ? [image.caption] : [])])];
  if (captions.length > 250 || figures.some(image => [image.alt, image.caption, image.credit].some(value => value && value.length > 8192))) {
    return hold("article-media-metadata");
  }
  return { kind: "whole", original: {
    language, headline, perex, paragraphs, captions, figures, sourceUrl: actual.href,
    publishedAt, byline: byline ? safeText(byline) || undefined : undefined,
    imageCreditUrl: figures.find(image => image.lead)?.creditUrl,
  } };
}
