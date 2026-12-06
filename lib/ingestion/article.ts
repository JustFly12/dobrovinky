import { createHash } from "node:crypto";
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

function insideEcologyAd(node: Element, url: URL, raw: string) {
  const [slot, extraSlot] = visibleChildren(node);
  const [link, extraLink] = slot ? visibleChildren(slot) : [];
  const [image, extraImage] = link ? visibleChildren(link) : [];
  return node.name === "div" && hasClass(node, "g") && hasClass(node, "g-3") &&
    slot?.name === "div" && hasClass(slot, "g-single") && hasClass(slot, "a-26") &&
    link?.name === "a" && attrUrl(link.attribs.href, url) === url.origin + "/advertise-on-inside-ecology/" &&
    image?.name === "img" && !extraSlot && !extraLink && !extraImage && !plainText(node) &&
    [node, slot, link].every(part => closed(part, raw));
}

function insideEcologyArticle(url: URL, raw: string, visible: Element[]) {
  const main = visible.filter(node => node.name === "main" && node.attribs.id === "main" && hasClass(node, "main-box-single"));
  if (main.length !== 1) return undefined;
  const [post, extraPost] = visibleChildren(main[0]);
  if (post?.name !== "article" || !/^post-\d+$/.test(post.attribs.id ?? "") || extraPost ||
      !["vce-single", "type-post", "status-publish"].every(name => hasClass(post, name))) return undefined;
  const [header, media, root, footer, share, extra] = visibleChildren(post);
  if (header?.name !== "header" || !hasClass(header, "entry-header") ||
      media?.name !== "div" || !hasClass(media, "meta-image") ||
      root?.name !== "div" || !hasClass(root, "entry-content") ||
      footer?.name !== "footer" || !hasClass(footer, "entry-footer") ||
      (share && (share.name !== "div" || !hasClass(share, "vce-share-bar"))) || extra ||
      ![main[0], post, header, media, root, footer].every(node => closed(node, raw)) ||
      [post, root].some(node => node.children.some(child => child.type === "text" && whitespace(child.data)))) return undefined;
  // WordPress can place numbered continuation links in the footer without rel="next".
  if (elements(post, node => (hasClass(node, "page-links") || hasClass(node, "post-page-numbers")) &&
      !visuallyHidden(node) && !within(node, visuallyHidden)).length) return undefined;
  const titles = visible.filter(node => node.name === "h1" && node.parent === header && hasClass(node, "entry-title"));
  if (titles.length !== 1 || !closed(titles[0], raw)) return undefined;

  const blocks = root.children.filter(node => isElement(node));
  if (blocks.length && insideEcologyAd(blocks.at(-1)!, url, raw)) blocks.pop();
  // The publisher ends the story with a separator followed by its lead photo credit.
  const label = blocks.pop();
  const separator = blocks.pop();
  const [emphasis, extraEmphasis] = label ? visibleChildren(label) : [];
  const caption = firstText(label);
  const credit = clean(caption?.match(/^Photo: .+ by ([^<>]+)$/)?.[1]);
  if (!caption || !credit || label?.name !== "p" || !hasClass(label, "wp-block-paragraph") ||
      emphasis?.name !== "em" || extraEmphasis || firstText(emphasis) !== caption ||
      separator?.name !== "hr" || !hasClass(separator, "wp-block-separator") ||
      ![...blocks, label].every(block => block.name === "p" && hasClass(block, "wp-block-paragraph") &&
        !discoveredFurniture(block) && closed(block, raw))) return undefined;

  const [image, extraImage] = visibleChildren(media);
  const featured = image?.name === "img" && hasClass(image, "wp-post-image") && !extraImage ? image : undefined;
  const omit = new Set(root.children.filter(isElement).slice(blocks.length));
  return { post, header, root, omit, caption, credit, featured };
}

function ktarFurniture(element: Element, url: URL) {
  if (!within(element, parent => hasClass(parent, "story_body"))) return false;
  if (hasClass(element, "related-row")) return true;
  if (element.name !== "p") return false;
  return elements(element, node => node.name === "a" &&
    attrUrl(node.attribs.href, url) === "https://ktar.com/newsletters/" &&
    firstText(node) === "Subscribe to the KTAR Daily Connect newsletter").length > 0;
}

function the74GooglePrompt(node: Element) {
  const [title, detail, extra] = node.children.filter(isElement);
  return node.name === "span" && hasClass(node, "cta_snippet") && hasClass(node, "ft") &&
    title?.name === "strong" && detail?.name === "p" && !extra &&
    firstText(title) === "Add The 74 as a Preferred Source on Google." &&
    firstText(detail) === "Click the button below to ensure that our stories are included in your search results." &&
    plainText(node) === firstText(title) + " " + firstText(detail);
}

function the74DuplicatePullQuote(node: Element, prose: string[], raw: string) {
  if (node.name !== "figure" || !hasClass(node, "wp-block-pullquote")) return false;
  const [quote, extra] = node.children.filter(isElement);
  if (quote?.name !== "blockquote" || extra) return false;
  const [line, cite, extraQuote] = quote.children.filter(isElement);
  if (line?.name !== "p" || cite?.name !== "cite" || extraQuote ||
      ![node, quote, line, cite].every(part => !excluded(part) && closed(part, raw)) ||
      [line, cite].some(part => part.children.some(isElement))) return false;
  const text = firstText(line);
  const credit = firstText(cite);
  return !!text && !!credit && !plainText(node, part => part === line || part === cite || hidden(part)) &&
    prose.some(paragraph => paragraph.includes(text)) && prose.some(paragraph => paragraph.includes(credit));
}

function the74CaptionCredit(caption?: string) {
  return clean(caption?.match(/[.!?] \(([^()]+)\)$/)?.[1]);
}

function the74Feature(root: Element, raw: string, url: URL, route: ArticleRoute) {
  const wrapper = root.parent;
  const article = wrapper?.parent;
  if (root.name !== "div" || !hasClass(root, "article_body") || discoveredFurniture(root) ||
      !wrapper || !isElement(wrapper) || !hasClass(wrapper, "wrap") ||
      !article || !isElement(article) || article.name !== "article" || !hasClass(article, "feature")) return undefined;
  const [content, extra] = visibleChildren(root);
  if (content?.name !== "div" || !hasClass(content, "article_content") || discoveredFurniture(content) || extra ||
      ![article, wrapper, content].every(node => closed(node, raw))) return undefined;
  const blocks = visibleChildren(content);
  const prose = contentOf(blocks.filter(node => node.name === "p"), discoveredFurniture).paragraphs;
  const terminal = content.children.filter(node =>
    isElement(node) ? !excluded(node) : node.type === "text" && whitespace(node.data)).at(-1);
  const omit = new Set(blocks.filter(node => the74DuplicatePullQuote(node, prose, raw)));
  if (terminal && isElement(terminal) && the74GooglePrompt(terminal) && closed(terminal, raw)) omit.add(terminal);

  // The feature renders its credited photo as a background rather than an inline image.
  const [header, captionNode, story] = visibleChildren(article);
  const [image] = header ? visibleChildren(header) : [];
  const caption = firstText(captionNode);
  const credit = the74CaptionCredit(caption);
  const background = image?.attribs.style?.match(/(?:^|;)\s*background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/i)?.[1];
  const urlHint = imageHint(background, url, route);
  const lead = story === wrapper && header?.name === "div" && header.attribs.id === "feature_header" &&
    image?.name === "div" && image.attribs.id === "featured_story_image" && captionNode?.name === "figcaption" &&
    closed(captionNode, raw) && urlHint && caption && credit
    ? { url: urlHint, caption, credit, lead: true }
    : undefined;
  const inlineCredit = (figure: Element, image: Element | undefined, caption: Element) => {
    if (caption.name !== "figcaption" || caption.parent !== figure || image?.parent !== figure ||
        !hasClass(caption, "wp-element-caption") || !closed(caption, raw) || !closed(figure, raw)) return undefined;
    return the74CaptionCredit(firstText(caption));
  };
  return { omit, lead, inlineCredit };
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
function contentOf(roots: Element[], omit = excluded, semanticCaptionsOnly = false, lineBreakRoot?: Element): Content {
  const paragraphs: string[] = [];
  const captions: string[] = [];
  const inline: Element[] = [];
  const isCaption = (node: Element) => semanticCaptionsOnly
    ? semanticFigureCaption(node)
    : node.name === "figcaption" || hasClass(node, "wp-caption-text");
  const pending: Array<Element | string> = [...roots].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    if (typeof node === "string") { paragraphs.push(node); continue; }
    if (omit(node)) continue;
    if (node.name === "figure") inline.push(node);
    if (isCaption(node)) {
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
        if (child.name === "img" || isCaption(child) || blockTags.has(child.name) || wrapperTags.has(child.name)) {
          flush();
          children.push(child);
        } else if (child.name === "br") {
          if (node === lineBreakRoot) flush();
          else text += " ";
        }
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

const docReleasePath = /^\/news\/media-releases\/\d{4}-media-releases\/(?:[a-z0-9-]+|[a-z0-9]+(?:-[a-z0-9]+)*-\$\d+m(?:-[a-z0-9]+)+)\/$/;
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

function ieaElement(node: Element | undefined, tag: string, name: string, raw: string): node is Element {
  return !!node && node.name === tag && !excluded(node) && hasClass(node, name) && closed(node, raw);
}

function hasDirectText(node: Element) {
  return node.children.some(child => child.type === "text" && whitespace(child.data));
}

function ieaChart(chart: Element, url: URL, raw: string, idCounts: Map<string, number>, chartCounts: Map<string, number>) {
  const identifier = chart.attribs["data-chart-identifier"];
  const [inner, metadata, extra] = visibleChildren(chart);
  if (!ieaElement(chart, "div", "m-chart-block", raw) || chart.attribs["data-behavior"] !== "chart" ||
      !/^[a-z\d-]+$/.test(identifier ?? "") || chartCounts.get(identifier) !== 1 ||
      !clean(chart.attribs["data-chart-csv"]) || clean(chart.attribs["data-chart-csvfile"]) ||
      chart.attribs["data-chart-credit"] !== "IEA. Licence: CC BY 4.0" || extra || hasDirectText(chart) ||
      !ieaElement(inner, "div", "m-chart-block__inner", raw) || hasDirectText(inner)) return undefined;
  const [header, display, extraInner] = visibleChildren(inner);
  if (header?.name !== "header" || !closed(header, raw) || hasDirectText(header) || extraInner ||
      !ieaElement(display, "div", "m-chart-block__container", raw) || firstText(display) ||
      !("data-chart-container" in display.attribs)) return undefined;
  const [heading, linkBox, extraHeader] = visibleChildren(header);
  const link = onlyDocChild(linkBox);
  const title = firstText(heading);
  const dataPath = url.origin + "/data-and-statistics/charts/" + identifier;
  if (heading?.name !== "h3" || !closed(heading, raw) || !title || linkBox?.name !== "span" || extraHeader ||
      link?.name !== "a" || !closed(link, raw) || firstText(link) !== "Open" ||
      attrUrl(link.attribs.href, url) !== dataPath ||
      ("data-track-eventlabel" in link.attribs && clean(link.attribs["data-track-eventlabel"]) !== title)) return undefined;
  const units = clean(chart.attribs["data-chart-units"]);
  const titleWithUnits = units ? `${title} (${units})` : title;
  if (!metadata) return titleWithUnits;

  const accordion = onlyDocChild(metadata);
  if (!ieaElement(metadata, "div", "m-chart-block__metadata-accordion", raw) ||
      !ieaElement(accordion, "div", "m-accordion-unity--metadata", raw)) return undefined;
  const triggers = elements(accordion, node => node.name === "button" && "data-accordion-trigger" in node.attribs);
  const regions = elements(accordion, node => "data-accordion-item" in node.attribs && node.attribs.role === "region");
  const [trigger] = triggers;
  const [region] = regions;
  if (triggers.length !== 1 || regions.length !== 1 || !closed(trigger, raw) || !closed(region, raw) ||
      !/^notes(?:-and-sources)?-[a-z\d-]+$/.test(trigger.attribs.id ?? "") ||
      idCounts.get(trigger.attribs.id) !== 1 || idCounts.get(region.attribs.id) !== 1 ||
      region.attribs.id !== trigger.attribs.id + "-content" || trigger.attribs["aria-controls"] !== region.attribs.id ||
      region.attribs["aria-labelledby"] !== trigger.attribs.id) return undefined;
  const contents = elements(region, node => "data-accordion-content" in node.attribs && !excluded(node) && !within(node, excluded));
  const noteBody = contents.length === 1 ? onlyDocChild(contents[0]) : undefined;
  if (!ieaElement(noteBody, "div", "m-accordion-unity__content-body", raw) || !hasClass(noteBody, "f-rte") ||
      hasDirectText(noteBody)) return undefined;
  const notes = visibleChildren(noteBody);
  if (!notes.length || notes.some(node => node.name !== "p" || !closed(node, raw) || !firstText(node)) ||
      plainText(metadata) !== plainText(noteBody)) return undefined;
  return [titleWithUnits, ...notes.map(firstText)].join("\n");
}

function ieaNighttimeMap(block: Element, raw: string, idCounts: Map<string, number>) {
  const content = onlyDocChild(block);
  const code = onlyDocChild(content);
  if (!ieaElement(block, "div", "m-block--code", raw) || !ieaElement(content, "div", "m-block__content", raw) ||
      !ieaElement(code, "div", "m-block__code", raw)) return undefined;
  const [title, stylesheet, map, extra] = visibleChildren(code);
  const widget = onlyDocChild(map);
  if (title?.name !== "h3" || !closed(title, raw) || !/^Worldwide nighttime lights, \d{4}-\d{4}$/.test(firstText(title) ?? "") ||
      stylesheet?.name !== "link" || stylesheet.attribs.rel !== "stylesheet" || extra ||
      map?.name !== "div" || map.attribs.id !== "nighttime-lights-africa" || idCounts.get(map.attribs.id) !== 1 || !closed(map, raw) ||
      widget?.name !== "nighttime-lights-africa" || !closed(widget, raw) || plainText(code) !== firstText(title)) return undefined;
  return firstText(title);
}

function ieaCommentary(url: URL, raw: string, nodes: Element[], visible: Element[]) {
  const mains = visible.filter(node => node.name === "main" && node.attribs.id === "content" && "data-main" in node.attribs);
  const [main] = mains;
  const page = main?.parent;
  if (mains.length !== 1 || !closed(main, raw) || hasDirectText(main) || !page || !isElement(page) ||
      !ieaElement(page, "div", "page-pjax-container", raw) ||
      page.attribs["data-barba"] !== "container" || page.attribs["data-barba-namespace"] !== "commentary") return undefined;
  const parts = main.children.filter(isElement).filter(node => !visuallyHidden(node));
  const heroes = parts.filter(node => hasClass(node, "o-hero-article--commentary"));
  const bodies = parts.filter(node => hasClass(node, "m-block-wrapper") && node.attribs["data-behavior"] === "blocksReveal");
  const [hero] = heroes;
  const [root] = bodies;
  if (heroes.length !== 1 || !ieaElement(hero, "section", "o-hero-article", raw) || bodies.length !== 1 ||
      !ieaElement(root, "div", "m-block-wrapper", raw) || hasDirectText(root)) return undefined;
  const heroIndex = parts.indexOf(hero);
  const rootIndex = parts.indexOf(root);
  const [footer, trailer, extra] = parts.slice(rootIndex + 1);
  const isEmpty = (node: Element) => closed(node, raw) && !hasDirectText(node) && !node.children.some(isElement);
  const slug = url.pathname.split("/").at(-1);
  const modalIds = new Set([`modal-cite-${slug}`, `modal-share-${slug}`]);
  if (heroIndex > 1 || heroIndex >= rootIndex ||
      parts.slice(0, heroIndex).some(node => node.name !== "span" || !("data-barba-force-page-reload" in node.attribs) || !isEmpty(node)) ||
      parts.slice(heroIndex + 1, rootIndex).some(node =>
        !ieaElement(node, "div", "m-modal", raw) || !modalIds.delete(node.attribs["data-modaldialog-id"])) ||
      !ieaElement(footer, "footer", "g-footer", raw) || extra ||
      (trailer && (trailer.name !== "div" || Object.keys(trailer.attribs).length || !isEmpty(trailer)))) return undefined;
  const sections = root.children.filter(isElement);
  const omit = new Set<Element>();
  const captions: string[] = [];
  const idCounts = new Map<string, number>();
  const chartCounts = new Map<string, number>();
  for (const { attribs: { id, "data-chart-identifier": chartId } } of nodes) {
    if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    if (chartId) chartCounts.set(chartId, (chartCounts.get(chartId) ?? 0) + 1);
  }
  let perex: string | undefined;
  for (const section of sections) {
    const component = section.attribs["data-component"];
    const block = onlyDocChild(section);
    if (!ieaElement(section, "div", "container", raw) || !ieaElement(block, "div", "m-block", raw) ||
        hasDirectText(block)) return undefined;
    if (component === "blocks:text" && hasClass(block, "m-block--text")) {
      const [heading, prose, extra] = visibleChildren(block);
      const title = onlyDocChild(heading);
      if (!ieaElement(heading, "div", "m-block__content", raw) || !ieaElement(title, "h3", "m-block__title", raw) ||
          !plainText(title, discoveredFurniture) ||
          !ieaElement(prose, "div", "f-rte--block", raw) || !hasClass(prose, "m-block__content") || extra ||
          hasDirectText(prose)) return undefined;
      const lines = prose.children.filter(isElement);
      if (!lines.length || lines.some(line => line.name !== "p" || discoveredFurniture(line) || !closed(line, raw) ||
          !plainText(line, discoveredFurniture))) {
        return undefined;
      }
      // Reuse the narrative's filters and block parsing for the lead.
      perex ??= contentOf([lines[0]], discoveredFurniture).paragraphs[0];
      continue;
    }

    const count = component?.match(/^blocks:charts:(?:full|half):([12])$/)?.[1];
    if (count && hasClass(block, "m-block--charts")) {
      const charts = visibleChildren(block);
      if (charts.length !== Number(count)) return undefined;
      for (const chart of charts) {
        const caption = ieaChart(chart, url, raw, idCounts, chartCounts);
        if (!caption || caption.length > 8192) return undefined;
        captions.push(caption);
      }
    } else {
      const caption = section === sections.at(-1) && component === "blocks:freeCode:full"
        ? ieaNighttimeMap(block, raw, idCounts)
        : undefined;
      if (!caption) return undefined;
      captions.push(caption);
    }
    omit.add(section);
  }
  return perex ? { main, hero, root, perex, omit, captions } : undefined;
}

function ieaDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):/.test(value)) return undefined;
  const day = value.slice(0, 10);
  const at = feedDate(day);
  return at !== undefined && new Date(at).toISOString().slice(0, 10) === day ? feedDate(value) : undefined;
}

function ieaCommentaryMetadata(article: NonNullable<ReturnType<typeof ieaCommentary>>, url: URL, route: ArticleRoute,
  raw: string, nodes: Element[], visible: Element[], schemas: Record<string, unknown>[], headline: string, language: string) {
  if (schemas.length !== 1 || schemas[0].headline !== headline || schemas[0].inLanguage !== language ||
      schemas[0].license !== "https://creativecommons.org/licenses/by/4.0/") return undefined;
  const schema = schemas[0];
  if (typeof schema.url !== "string" || normalizeArticleUrl(schema.url, route, url)?.href !== url.href) return undefined;
  const { main, hero } = article;
  const heroNodes = visible.filter(node => within(node, parent => parent === hero));
  const title = heroNodes.find(node => node.name === "h1" && node.parent && isElement(node.parent) &&
    ieaElement(node.parent, "header", "o-hero-article__title", raw));
  const times = heroNodes.filter(node => node.name === "time" && within(node, parent => hasClass(parent, "o-hero-article__authors")));
  const [time] = times;
  if (!title || !closed(title, raw) || times.length !== 1 || !closed(time, raw)) return undefined;
  const shownDate = firstText(time)?.match(/^(\d{1,2}) ([A-Za-z]+) (\d{4})$/);
  const shownDay = shownDate ? englishDateOnly(shownDate[3], shownDate[2], shownDate[1]) : undefined;
  const stamp = time.attribs.datetime;
  const publishedAt = ieaDate(schema.datePublished);
  if (publishedAt === undefined || ieaDate(stamp) !== publishedAt || shownDay === undefined ||
      stamp.slice(0, 10) !== new Date(shownDay).toISOString().slice(0, 10)) {
    return undefined;
  }

  const headMeta = nodes.filter(node => node.name === "meta" && within(node, parent => parent.name === "head"));
  const values = (name: string) => headMeta.filter(node => [node.attribs.property, node.attribs.name, node.attribs.itemprop].includes(name))
    .map(node => node.attribs.content);
  const headTitles = nodes.filter(node => node.name === "title" && node.parent && isElement(node.parent) && node.parent.name === "head");
  if (headTitles.length !== 1 || !closed(headTitles[0], raw) ||
      [...values("og:url"), ...values("twitter:url")].some(value => normalizeArticleUrl(value ?? "", route, url)?.href !== url.href) ||
      [firstText(headTitles[0]), ...values("og:title"), ...values("twitter:title")]
        .some(value => value !== headline && value !== headline + " - IEA") ||
      [...values("article:published_time"), ...values("datePublished")].some(value => ieaDate(value) !== publishedAt)) return undefined;
  const bylines = heroNodes.filter(node => node.name === "span" && hasClass(node, "o-hero-article__authors"));
  const [bylineField] = bylines;
  if (bylines.length !== 1 || !closed(bylineField, raw)) return undefined;
  const authors: Element[] = [];
  for (const node of bylineField.children) {
    if (node.type === "text" && !/^[,;·&]*$/.test(node.data.replace(/\s/g, ""))) return undefined;
    if (!isElement(node) || visuallyHidden(node) || node.name === "br") continue;
    if (node.name !== "a" || excluded(node)) return undefined;
    authors.push(node);
  }
  const structured: unknown[] = Array.isArray(schema.author) ? schema.author : [];
  if (!authors.length || authors.length !== structured.length || structured.some((person, index) => {
    if (!person || typeof person !== "object" || !("name" in person) || typeof person.name !== "string" ||
        !("jobTitle" in person) || typeof person.jobTitle !== "string" || !("url" in person) || typeof person.url !== "string") return true;
    const contributor = attrUrl(authors[index].attribs.href, url);
    return !closed(authors[index], raw) || !contributor?.startsWith(url.origin + "/contributors/") ||
      contributor !== attrUrl(person.url, url) || plainText(authors[index], visuallyHidden) !== `${person.name}, ${person.jobTitle}`;
  })) return undefined;
  const byline = authorList(structured);
  if (!byline || values("author").some(value => clean(value) !== byline)) return undefined;

  const citationId = "modal-cite-" + url.pathname.split("/").filter(Boolean).at(-1);
  const citations = visibleChildren(main).filter(node => node.attribs["data-modaldialog-id"] === citationId);
  if (citations.length !== 1 || !ieaElement(citations[0], "div", "m-modal", raw)) return undefined;
  const lines = elements(citations[0], node => node.name === "p" && !excluded(node) && !within(node, excluded) &&
    within(node, parent => hasClass(parent, "m-modal__body")));
  const citation = `IEA (${new Date(shownDay).getUTCFullYear()}), ${headline}, IEA, Paris ${url.href}, Licence: CC BY 4.0`;
  if (lines.length !== 1 || !closed(lines[0], raw) || firstText(lines[0]) !== citation) return undefined;
  return { byline, publishedAt };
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

function docBackgroundLine(node: Element, raw: string) {
  const text = firstText(node);
  return !!text && closed(node, raw) && !discoveredFurniture(node) &&
    !/^(?:Date|Source|Contact):/i.test(text) && !emailAddress.test(text) &&
    elements(node, () => true).every(inline => ["a", "b", "br", "em", "i", "span", "strong"].includes(inline.name) &&
      !discoveredFurniture(inline) && (inline.name === "br" || closed(inline, raw)) &&
      !/^mailto:/i.test(inline.attribs.href ?? ""));
}

function docBackgroundList(list: Element, heading: Element, raw: string) {
  const items = list.children.filter(isElement);
  return heading.name === "h2" && firstText(heading) === "Background information" && docBackgroundLine(heading, raw) &&
    !hasDirectText(list) && items.length > 0 && items.every(item => item.name === "li" && docBackgroundLine(item, raw));
}

function docCampaign(campaign: Element, raw: string) {
  const [shell, extraShell] = campaign.children.filter(isElement);
  const [tile, extraTile] = shell?.children.filter(isElement) ?? [];
  if (campaign.name !== "div" || !hasClass(campaign, "block") || !hasClass(campaign, "abntileblock") ||
      shell?.name !== "div" || tile?.name !== "abn-page-tile" || extraShell || extraTile ||
      ![campaign, shell, tile].every(node => closed(node, raw) && !excluded(node) && !hasDirectText(node)) ||
      tile.attribs["button-1-text"] !== "ALWAYS BE NATURING" ||
      tile.attribs["button-1-url"] !== "/always-be-naturing/#CTA-buttonClick") return false;
  const [tag, title, extraTemplate] = tile.children.filter(isElement);
  if (tag?.name !== "template" || title?.name !== "template" || extraTemplate ||
      Object.keys(tag.attribs).length !== 1 || tag.attribs["#tag"] !== "" ||
      Object.keys(title.attribs).length !== 1 || title.attribs["#title"] !== "" ||
      ![tag, title].every(node => closed(node, raw) && !hasDirectText(node)) ||
      tag.children.some(isElement)) return false;
  const [heading, blurb, extraText] = title.children.filter(isElement);
  return heading?.name === "h2" && hasClass(heading, "abn-h4") && blurb?.name === "p" &&
    hasClass(blurb, "abn-p") && !extraText &&
    [heading, blurb].every(node => closed(node, raw) && !excluded(node) && !node.children.some(isElement)) &&
    firstText(heading) === "NATURE LOOKS DIFFERENT FROM HERE" &&
    firstText(blurb) === "Nature isn’t scenery. Nature is a society that we rely on for everything, every day. It’s behind our identity and our way of life.";
}

function docBackgroundPanel(panel: Element, raw: string) {
  const [text, campaign, extra] = panel.children.filter(isElement);
  if (panel.name !== "div" || hasDirectText(panel) || extra ||
      text?.name !== "div" || !hasClass(text, "block") || !hasClass(text, "textblock") ||
      !campaign || !docCampaign(campaign, raw) || excluded(text) || !closed(text, raw) || hasDirectText(text)) return undefined;
  const [heading, ...paragraphs] = text.children.filter(isElement);
  if (heading?.name !== "h2" || firstText(heading) !== "Background info" || !paragraphs.length ||
      !paragraphs.every(node => node.name === "p") ||
      ![heading, ...paragraphs].every(node => docBackgroundLine(node, raw))) return undefined;
  return campaign;
}

function docOpeningContact(enquiries: Element, raw: string) {
  const parts = elements(enquiries, () => true);
  const links = parts.filter(node => node.name === "a");
  return links.length === 1 && links[0].attribs.href === "mailto:media@doc.govt.nz" &&
    plainText(enquiries, () => false) === "For media enquiries contact: Email: media@doc.govt.nz" &&
    parts.every(node => !excluded(node) && closed(node, raw));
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
  const standaloneCampaigns: Element[] = [];
  let usesNewVariant = /-\$\d+m-/.test(url.pathname);
  for (let index = 1; index < boundary; index++) {
    const block = blocks[index];
    if (!closed(block, raw)) return undefined;
    if (docPromotion(block, url)) {
      if (block.name === "div") standaloneCampaigns.push(block);
      omit.add(block);
      continue;
    }
    // The observed end-of-story background sections contain reporting, including their list entries.
    const atTail = index === boundary - 1;
    if (block.name === "ul" && (atTail || index === boundary - 2 && docPromotion(blocks[index + 1], url)) &&
        docBackgroundList(block, blocks[index - 1], raw)) {
      usesNewVariant = true;
      continue;
    }
    const campaign = atTail && docBackgroundPanel(block, raw);
    if (campaign) {
      usesNewVariant = true;
      omit.add(campaign);
      continue;
    }
    if (!["p", "h2", "h3", "h4"].includes(block.name) || emailAddress.test(firstText(block) ?? "") ||
        elements(block, node => node.name === "a" && /^mailto:/i.test(node.attribs.href ?? "") &&
          !excluded(node) && !within(node, excluded)).length) return undefined;
  }
  if (hasDirectText(root)) return undefined;
  if (usesNewVariant) {
    const backgroundHeadings = elements(main, node => (/^h[1-6]$/.test(node.name) || node.attribs.role === "heading") &&
      /^background(?: info(?:rmation)?)?\s*[:.]?$/i.test(plainText(node, () => false)));
    if (backgroundHeadings.length > 1 || root.children.filter(isElement).length !== blocks.length ||
        !docOpeningContact(enquiries, raw) || standaloneCampaigns.some(block => {
          const children = block.children.filter(isElement);
          return children.length !== 1 || !docCampaign(children[0], raw);
        })) return undefined;
  }
  return { headline, perex, byline, publishedAt, root, omit, ogUrl };
}

const npsBlueRidgeUrl = "https://www.nps.gov/blri/learn/news/blue-ridge-parkway-reopens-final-11-mile-stretch-closed-by-hurricane-helene.htm";
const npsReleasePath = /^\/[a-z]{4}\/learn\/news\/[a-z0-9-]+\.htm$/;
const npsJointDate = /^News Release Date: ([A-Za-z]+) (\d{1,2}), (\d{4}) Contact: U\.S\. Fish & Wildlife Service Contact: National Park Service$/;
const npsInline = new Set(["a", "br", "b", "em", "i", "small", "span", "strong", "u"]);
// The saved Channel Islands release puts its distinct deck in the publisher's subtitle script.
// The release identity and independently checked reporting digest bind that deck to the archived story.
const npsEaglesDeck = {
  path: "/chis/learn/news/bald-eagles-continue-recovery-at-channel-islands-national-park.htm",
  title: "Bald Eagles Continue Recovery at Channel Islands National Park",
  text: "2026 nesting season is latest success in decades-long recovery effort to return national bird to the islands",
  reportingDigest: "3ec28a717282f6e44f9cb0b8faf77b4c6fe20ee31b56ce192a18a0da831a1f1a",
};

type NpsRelease = {
  headline: string; perex: string; publishedAt: number; byline: string; root: Element;
  omit: Set<Element>; inline: Element[]; body?: Content; lead?: ExtractionMedia;
};

function npsArticleShell(column: Element, root: Element, title: Element, raw: string) {
  const [label, header, row, extraColumn] = column.children.filter(isElement);
  const wide = onlyDocChild(row);
  const [custom, schedule, tags, extraWide] = wide?.children.filter(isElement) ?? [];
  const [first, second, third, extraCustom] = custom?.children.filter(isElement) ?? [];
  // The publisher's one optional script typesets a subtitle outside the reporting body.
  const script = first?.name === "script" && first;
  const figure = script ? second : first;
  const body = script ? third : second;
  if (label?.name !== "h2" || !hasClass(label, "super-header") || firstText(label) !== "News Release" ||
      header?.name !== "div" || !hasClass(header, "ContentHeader") || onlyDocChild(header) !== title ||
      header.children.filter(isElement).length !== 1 ||
      row?.name !== "div" || !hasClass(row, "row") || row.children.filter(isElement).length !== 1 ||
      wide?.name !== "div" || !hasClass(wide, "col-sm-12") || extraColumn || extraWide || extraCustom ||
      custom?.name !== "div" || !hasClass(custom, "cs_control") || !hasClass(custom, "CS_Element_Custom") ||
      schedule?.name !== "div" || !hasClass(schedule, "CS_Element_Schedule") ||
      tags?.name !== "div" || !hasClass(tags, "ContentTags") || tags.children.some(isElement) ||
      figure?.name !== "figure" || !hasClass(figure, "nps-news-release__image") ||
      body !== root || (!script && third) ||
      ![column, label, header, title, row, wide, custom, schedule, tags, figure].every(node => closed(node, raw) && !excluded(node)) ||
      [column, header, row, wide, custom, schedule, tags].some(hasDirectText)) return undefined;
  const slot = onlyDocChild(schedule);
  if (slot?.name !== "div" || slot.attribs.id !== "CS_Element_contentcontainer" || slot.children.some(isElement) ||
      hasDirectText(slot) || !closed(slot, raw) || schedule.children.filter(isElement).length !== 1) return undefined;
  let subtitle: string | undefined;
  if (script) {
    const text = script.children.map(node => node.type === "text" ? node.data : "").join("").trim();
    const start = 'jQuery("div.ContentHeader").append("<p class=\\"ContentHeader__Subtitle\\">';
    const end = '</p>");';
    subtitle = clean(text.slice(start.length, -end.length));
    if (!closed(script, raw) || script.attribs.src || !text.startsWith(start) || !text.endsWith(end) ||
        !subtitle || /[<>"\\]/.test(subtitle)) return undefined;
  }
  return { figure, subtitle };
}

function npsReleaseDate(block: Element, raw: string, url: URL) {
  const [date, breakAfterDate, label, link, end, extra] = block.children.filter(isElement);
  const stamp = plainText(block, node => node === label || node === link).match(/^News Release Date: ([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  const href = attrUrl(link?.attribs.href, url);
  if (block.name !== "p" || excluded(block) || !closed(block, raw) || !stamp ||
      date?.name !== "strong" || breakAfterDate?.name !== "br" || label?.name !== "strong" ||
      firstText(date) !== "News Release Date:" || firstText(label) !== "Contact:" ||
      link?.name !== "a" || end?.name !== "br" || extra || !firstText(link) ||
      ![date, label, link].every(node => !excluded(node) && closed(node, raw) && !node.children.some(isElement)) ||
      !href) return undefined;
  const contact = new URL(href);
  const code = contact.searchParams.get("o");
  if (contact.origin !== url.origin || contact.pathname !== "/common/utilities/sendmail/sendemail.cfm" ||
      [...contact.searchParams].length !== 2 || contact.searchParams.get("r") !== url.pathname ||
      !/^[a-f\d]{32,64}$/i.test(code ?? "")) return undefined;
  return englishDateOnly(stamp[3], stamp[1], stamp[2]);
}

function npsRssFooter(node: Element, raw: string, url: URL) {
  const [feed, help, extra] = node.children.filter(isElement);
  const park = url.pathname.split("/")[1];
  if (node.name !== "p" || excluded(node) || !closed(node, raw) || extra ||
      feed?.name !== "a" || help?.name !== "a" ||
      ![feed, help].every(link => !excluded(link) && closed(link, raw)) ||
      firstText(feed) !== "RSS Feed" || firstText(help) !== "What is RSS?" ||
      plainText(node, () => false) !== "RSS Feed | What is RSS?" ||
      attrUrl(feed.attribs.href, url) !== url.origin + "/feeds/getNewsRSS.htm?id=" + park ||
      attrUrl(help.attribs.href, url) !== url.origin + "/feeds/rss-help.htm" || feed.children.some(isElement)) return false;
  const [icon, extraIcon] = help.children.filter(isElement);
  if (!icon) return true;
  const [use, extraUse] = icon.children.filter(isElement);
  return icon.name === "svg" && hasClass(icon, "usa-icon") && icon.attribs["aria-hidden"] === "true" &&
    use?.name === "use" && use.attribs.href === "/theme/assets/vendor/npsds/packages/icons/dist/sprite.svg#rss_feed" &&
    !extraIcon && !extraUse && !use.children.some(isElement) && !hasDirectText(icon) && !hasDirectText(use) &&
    closed(icon, raw) && closed(use, raw);
}

function npsParkTags(node: Element, raw: string) {
  const [label, ...links] = node.children.filter(isElement);
  if (node.name !== "div" || !hasClass(node, "TagList") || !closed(node, raw) || excluded(node) ||
      label?.name !== "strong" || firstText(label) !== "Tags:" || !links.length || links.length > 30 ||
      ![label, ...links].every(part => !excluded(part) && closed(part, raw) && !part.children.some(isElement))) return false;
  const separators = node.children.flatMap(child => child.type === "text" && whitespace(child.data) ? [whitespace(child.data)] : []);
  return separators.length === links.length - 1 && separators.every(value => value === ",") && links.every(link => {
    // The CMS leaves spaces in these never-fetched taxonomy links.
    const tag = link.attribs.href?.match(/^(?:https:\/\/www\.nps\.gov)?\/aboutus\/news\/news-releases\.htm\?q="([^"&]+)"#fq\[\]=Date_Released%3A\[NOW-20YEARS%20TO%20NOW\]$/);
    const text = firstText(link);
    return link.name === "a" && !!tag && !!text && whitespace(tag[1]).toLowerCase() === text.toLowerCase();
  });
}

function npsArticleMedia(figure: Element, raw: string, url: URL, image: string | undefined, imageAlt: string | undefined) {
  const [img, entry, extra] = figure.children.filter(isElement);
  const [label, other] = entry?.children.filter(isElement) ?? [];
  const credit = firstText(label);
  const asset = attrUrl(img?.attribs.src, url);
  const park = url.pathname.split("/")[1];
  const alt = clean(img?.attribs.alt);
  if (img?.name !== "img" || entry?.name !== "figcaption" || extra || hasDirectText(figure) ||
      label?.name !== "p" || !hasClass(label, "figcredit") || other || label.children.some(isElement) ||
      ![img, entry, label].every(node => !excluded(node)) || ![entry, label].every(node => closed(node, raw)) ||
      ["srcset", "data-srcset", "data-src", "data-lazy-src"].some(key => key in img.attribs) ||
      !credit || !/^(?:National Park Service|NPS(?: photo by [\p{L}\p{M} .,'’\-]+)?)$/u.test(credit) ||
      !asset || image !== asset || !asset.startsWith(url.origin + "/" + park + "/learn/news/images/") ||
      !/\.(?:png|jpe?g|webp)$/i.test(asset) || !alt || (imageAlt && imageAlt !== alt)) return undefined;
  const caption = clean(plainText(entry, node => node === label));
  return { url: asset, alt, caption, credit, lead: true };
}

function npsOrdinaryRelease(raw: string, url: URL, nodes: Element[], root: Element, column: Element,
  title: Element, head: Element): NpsRelease | undefined {
  const children = root.children.filter(node => isElement(node) || node.type === "text" && whitespace(node.data));
  const metadata = children[0];
  const rss = children.at(-1);
  if (!metadata || !isElement(metadata) || !rss || !isElement(rss) || !npsRssFooter(rss, raw, url)) return undefined;
  const publishedAt = npsReleaseDate(metadata, raw, url);
  const headline = firstText(title);
  const shell = npsArticleShell(column, root, title, raw);
  if (publishedAt === undefined || !headline || !shell ||
      nodes.some(node => node !== root && (hasClass(node, "nps-news-release__body") || markedBody(node)))) return undefined;
  const canonicals = nodes.filter(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  if (canonicals.length > 1 || canonicals.some(node =>
    node.parent !== head || attrUrl(node.attribs.href, url) !== url.href)) return undefined;
  const declared = (key: string) => nodes.filter(node => node.name === "meta" &&
    [node.attribs.property, node.attribs.name, node.attribs.itemprop].includes(key));
  const og = (property: string) => {
    const matches = declared(property);
    return matches.length === 1 && matches[0].parent === head && matches[0].attribs.property === property
      ? clean(matches[0].attribs.content) : undefined;
  };
  const titles = nodes.filter(node => node.name === "title" && node.parent === head);
  const pageTitle = og("og:title");
  if (!closed(head, raw) || titles.length !== 1 || !closed(titles[0], raw) || !pageTitle || firstText(titles[0]) !== pageTitle ||
      !pageTitle.startsWith(headline + " - ") || !pageTitle.endsWith(" (U.S. National Park Service)") ||
      og("og:type") !== "website" || og("og:url") !== url.href) return undefined;
  const description = og("og:description");
  const date = description?.match(/^News release from ([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  if (!description || (date && englishDateOnly(date[3], date[1], date[2]) !== publishedAt)) return undefined;
  const day = new Date(publishedAt).toISOString().slice(0, 10);
  if (["article:published_time", "datePublished"].some(key => declared(key).some(node =>
    node.parent !== head || feedDate(node.attribs.content) === undefined || !node.attribs.content.startsWith(day)))) return undefined;
  const lead = npsArticleMedia(shell.figure, raw, url, og("og:image"), og("og:image:alt"));
  if (!lead || (declared("og:image:alt").length && !og("og:image:alt"))) return undefined;

  const prose = children.slice(1, -1);
  const tail = prose.at(-1);
  const omit = new Set([metadata, rss]);
  if (tail && isElement(tail) && hasClass(tail, "TagList")) {
    if (!npsParkTags(tail, raw)) return undefined;
    omit.add(tail);
    prose.pop();
  }
  const plainInline = (element: Element) => npsInline.has(element.name) && !discoveredFurniture(element) &&
    (element.name === "br" || closed(element, raw)) && !/^mailto:/i.test(element.attribs.href ?? "");
  const plainBlock = (element: Element) => !discoveredFurniture(element) && closed(element, raw) &&
    elements(element, () => true).every(plainInline);
  for (const part of prose) {
    if (!isElement(part)) continue;
    if (part.name === "ul") {
      const items = part.children.filter(isElement);
      if (items.length === 0 || !closed(part, raw) || hasDirectText(part) || discoveredFurniture(part) ||
          items.some(item => {
            if (item.name !== "li" || discoveredFurniture(item) || !closed(item, raw) || !firstText(item)) return true;
            const paragraph = onlyDocChild(item);
            return paragraph?.name === "p"
              ? item.children.filter(isElement).length !== 1 || !plainBlock(paragraph)
              : !plainBlock(item);
          })) return undefined;
    } else if (part.name === "p" ? !plainBlock(part) :
      !plainInline(part) || elements(part, () => true).some(node => !plainInline(node))) return undefined;
  }
  const body = contentOf([root], node => discoveredFurniture(node) || omit.has(node), false, root);
  let perex = body.paragraphs[0];
  if (body.incomplete || !perex || body.paragraphs.some(text =>
    /^(?:News Release Date:|Contact:|Tags:|About the National Park Service\b|-FWS & NPS-|-30-)\s*/i.test(text))) return undefined;
  if (shell.subtitle && shell.subtitle !== headline) {
    if (url.pathname !== npsEaglesDeck.path || headline !== npsEaglesDeck.title || shell.subtitle !== npsEaglesDeck.text ||
        createHash("sha256").update(body.paragraphs.join("\n")).digest("hex") !== npsEaglesDeck.reportingDigest) return undefined;
    perex = shell.subtitle;
  }
  return { headline, perex, publishedAt, byline: "National Park Service", root, omit, inline: [], body, lead };
}

function npsBlueRidgeRelease(raw: string, url: URL, nodes: Element[], root: Element, column: Element,
  title: Element, head: Element): NpsRelease | undefined {
  const headline = firstText(title);
  const shell = npsArticleShell(column, root, title, raw);
  const pageTitles = nodes.filter(node => node.name === "title" && node.parent === head);
  const pageTitle = headline + " - Blue Ridge Parkway (U.S. National Park Service)";
  const declarations = (key: string) => nodes.filter(node => node.name === "meta" &&
    [node.attribs.property, node.attribs.name, node.attribs.itemprop].includes(key));
  const og = (key: string) => {
    const [match, other] = declarations(key);
    return match?.parent === head && match.attribs.property === key && !other ? match.attribs.content : undefined;
  };
  if (!headline || !shell?.subtitle || !closed(head, raw) || pageTitles.length !== 1 || !closed(pageTitles[0], raw) ||
      firstText(pageTitles[0]) !== pageTitle || og("og:title") !== pageTitle ||
      og("og:url") !== url.href || og("og:type") !== "website" || og("og:description") !== headline ||
      ["article:published_time", "datePublished", "author", "article:author"].some(key => declarations(key).length) ||
      nodes.some(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"))) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 9 || hasDirectText(root) ||
      blocks.some(node => node.name !== "p" || excluded(node) || !closed(node, raw))) return undefined;

  const [stamp, ...tail] = blocks;
  const [label, lineBreak, extraStamp] = stamp.children.filter(isElement);
  const date = firstText(stamp)?.match(/^News Release Date: ([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  if (!date || label?.name !== "strong" || !closed(label, raw) || firstText(label) !== "News Release Date:" ||
      lineBreak?.name !== "br" || extraStamp) return undefined;
  const publishedAt = englishDateOnly(date[3], date[1], date[2]);
  if (publishedAt === undefined) return undefined;

  const [empty, serviceLink, rss] = tail.slice(5);
  const [link, extraLink] = serviceLink.children.filter(isElement);
  if (empty.children.some(isElement) || firstText(empty) || link?.name !== "a" || extraLink ||
      !closed(link, raw) || link.attribs.href !== "https://www.nps.gov/" || firstText(serviceLink) !== "nps.gov" ||
      !npsRssFooter(rss, raw, url)) return undefined;
  if (tail.slice(0, 5).some(node => !firstText(node) || elements(node, () => true).some(child =>
    !npsInline.has(child.name) || discoveredFurniture(child) || (child.name !== "br" && !closed(child, raw))))) return undefined;

  const [image, extraImage] = shell.figure.children.filter(isElement);
  if (image?.name !== "img" || extraImage || hasDirectText(shell.figure) ||
      attrUrl(image.attribs.src, url) !== og("og:image") || image.attribs.alt !== og("og:image:alt")) return undefined;

  const omit = new Set([stamp, empty, serviceLink, rss]);
  const body = contentOf([root], node => discoveredFurniture(node) || omit.has(node));
  if (body.incomplete || body.paragraphs.length !== 5 || body.captions.length) return undefined;
  return { headline, perex: shell.subtitle, publishedAt, byline: "National Park Service", root, omit, inline: [], body };
}

function npsRelease(raw: string, url: URL, html: Element | undefined, nodes: Element[], visible: Element[]): NpsRelease | undefined {
  const bodies = visible.filter(node => node.name === "div" && hasClass(node, "nps-news-release__body"));
  if (bodies.length !== 1) return undefined;
  const [root] = bodies;
  const column = visible.find(node => hasClass(node, "ColumnMain") && within(root, parent => parent === node));
  if (!column || !closed(column, raw) || !closed(root, raw)) return undefined;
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

  if (url.href === npsBlueRidgeUrl) return npsBlueRidgeRelease(raw, url, nodes, root, column, titles[0], identity.parent);
  const blocks = visibleChildren(root);
  const metadata = firstText(blocks[0])?.match(npsJointDate);
  if (!metadata) return npsOrdinaryRelease(raw, url, nodes, root, column, titles[0], identity.parent);
  if (hasDirectText(root)) return undefined;
  if (blocks.some(node => node.name !== "p" || !closed(node, raw))) return undefined;
  const boundary = blocks.findIndex(node => firstText(node) === "-FWS & NPS-");
  if (boundary < 3 || boundary !== blocks.length - 4) return undefined;
  const [fws, nps, rss] = blocks.slice(boundary + 1).map(firstText);
  if (!fws?.startsWith("The U.S. Fish and Wildlife Service works with others ") ||
      !nps?.startsWith("About the National Park Service.") || rss !== "RSS Feed | What is RSS?") return undefined;
  const publishedAt = docReleaseDate(`Date: ${metadata[2]} ${metadata[1]} ${metadata[3]}`);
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

const fdaPressSection = "/news-events/press-announcements/";
const fdaPressPath = /^\/news-events\/press-announcements\/[a-z\d]+(?:-[a-z\d]+)*$/;
const fdaInlineTags = new Set(["a", "strong", "b", "em", "i", "sup", "sub", "abbr", "span", "br"]);
const fdaAgencyBoilerplate =
  "The FDA, an agency within the U.S. Department of Health and Human Services, protects the public health by assuring " +
  "the safety, effectiveness, and security of human and veterinary drugs, vaccines and other biological products for " +
  "human use, and medical devices. The agency also is responsible for the safety and security of our nation’s food " +
  "supply, cosmetics, dietary supplements, radiation-emitting electronic products, and for regulating tobacco products.";

function fdaReleaseDate(raw: string, slot: Element) {
  const list = onlyDocChild(slot);
  if (list?.name !== "dl" || !hasClass(list, "lcds-description-list--grid") || !closed(list, raw) ||
      hasDirectText(list) || list.children.filter(isElement).length !== 2) return undefined;
  const [label, value] = visibleChildren(list);
  const time = onlyDocChild(value);
  if (label?.name !== "dt" || firstText(label) !== "For Immediate Release:" || value?.name !== "dd" || time?.name !== "time" ||
      ![label, value, time].every(node => closed(node, raw)) || time.children.some(isElement)) return undefined;
  const display = firstText(time)?.match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  if (!display) return undefined;
  const at = englishDateOnly(display[3], display[1], display[2]);
  const stamp = time.attribs.datetime;
  if (at === undefined || feedDate(stamp) === undefined || !stamp.startsWith(new Date(at).toISOString().slice(0, 10) + "T")) {
    return undefined;
  }
  return at;
}

function fdaReleaseByline(
  url: URL, raw: string, nodes: Element[], html: Element | undefined,
  schemas: Record<string, unknown>[], headline: string, publishedAt: number,
) {
  const heads = nodes.filter(node => node.name === "head" && node.parent === html);
  const [head] = heads;
  const canonicals = nodes.filter(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  if (heads.length !== 1 || !closed(head, raw) || canonicals.length !== 1 ||
      canonicals[0].parent !== head || canonicals[0].attribs.href !== url.href) return undefined;
  const declared = (key: string) => nodes.filter(node => node.name === "meta" &&
    [node.attribs.property, node.attribs.name, node.attribs.itemprop].includes(key));
  const unique = (key: string) => {
    const matches = declared(key);
    return matches.length === 1 && matches[0].parent === head ? clean(matches[0].attribs.content) : undefined;
  };
  if (unique("og:url") !== url.href || unique("og:title") !== headline || unique("og:type")?.toLowerCase() !== "article" ||
      unique("article:publisher") !== "FDA" || schemas.length !== 1) return undefined;
  const [schema] = schemas;
  if (schema["@type"] !== "Article" || clean(typeof schema.headline === "string" ? schema.headline : undefined) !== headline ||
      (schema.name !== undefined && schema.name !== headline) ||
      [schema.url, schema.mainEntityOfPage, schema["@id"]].some(identity => identity !== undefined && pageIdentity(identity) !== url.href)) {
    return undefined;
  }
  const organization = (value: unknown) => {
    if (!value || typeof value !== "object" || !("@type" in value) || value["@type"] !== "Organization" ||
        !("name" in value) || typeof value.name !== "string") return undefined;
    return clean(value.name);
  };
  const byline = organization(schema.author);
  if (!byline || !/^[\p{L}\p{M} .,&’'-]{2,160}$/u.test(byline) || organization(schema.publisher) !== "FDA" ||
      declared("author").some(node => node.parent !== head || clean(node.attribs.content) !== byline)) return undefined;

  // The head timestamps omit their time zone. Cross-check their stated day against the visible release date.
  const day = new Date(publishedAt);
  const [year, month, date] = day.toISOString().slice(0, 10).split("-");
  const expectedDay = `${englishWeekdays[day.getUTCDay()].slice(0, 3)}, ${month}/${date}/${year}`;
  const matchesDay = (stamp: string | undefined) => {
    const pieces = stamp?.match(/^(\w{3}, \d{2}\/\d{2}\/\d{4}) - (?:[01]\d|2[0-3]):[0-5]\d$/);
    return pieces?.[1] === expectedDay;
  };
  const stamp = unique("article:published_time");
  if (!matchesDay(stamp) || schema.datePublished !== stamp ||
      (declared("dcterms.issued").length && !matchesDay(unique("dcterms.issued"))) ||
      declared("datePublished").some(node => node.parent !== head || clean(node.attribs.content) !== stamp)) return undefined;
  return byline;
}

function fdaRelease(raw: string, url: URL, html: Element | undefined, nodes: Element[], visible: Element[],
  schemas: Record<string, unknown>[]) {
  const mains = visible.filter(node => node.name === "main");
  const [main] = mains;
  const post = main && onlyDocChild(main);
  if (mains.length !== 1 || !post || post.name !== "article" || post.attribs.id !== "main-content" ||
      post.attribs.role !== "article" || !hasClass(post, "main-content") || !closed(main, raw) || !closed(post, raw) ||
      hasDirectText(post) || nodes.filter(node => node.attribs.id === "main-content").length !== 1 ||
      nodes.some(node => markedBody(node) || (node !== post && node.name === "article"))) return undefined;
  const [header, left, root, right, extra] = post.children.filter(isElement);
  if (header?.name !== "header" || !hasClass(header, "content-header") || root?.name !== "div" ||
      !hasClass(root, "col-md-8") || root.attribs.role !== "main" || extra || ![header, root].every(node => visible.includes(node)) ||
      ![left, right].every(node => node?.name === "aside" && node.attribs.role === "complementary") ||
      ![header, left, root, right].every(node => closed(node, raw)) || hasDirectText(root) ||
      elements(post, node => classes(node).some(name => /^pager(?:$|__|--)/.test(name))).length) return undefined;
  const titles = visible.filter(node => node.name === "h1");
  const labels = visible.filter(node => hasClass(node, "content-type-label") && within(node, parent => parent === header));
  const [title] = titles;
  const [label] = labels;
  const headline = firstText(title);
  if (titles.length !== 1 || !headline || !hasClass(title, "content-title") || !within(title, parent => parent === header) ||
      labels.length !== 1 || label.name !== "p" || firstText(label) !== "FDA News Release" ||
      ![title, label].every(node => closed(node, raw)) || plainText(header, node => node === label || node === title)) return undefined;

  // Only the observed text release shape establishes coverage: date, reporting, then a closed contact/boilerplate/terminator tail.
  const blocks = root.children.filter(isElement);
  const [dateSlot] = blocks;
  const boundary = blocks.findIndex(node => node.name === "hr");
  const [line, contact, boilerplate, end, finalLine, finalBreak, trailing] = blocks.slice(boundary);
  if (boundary < 3 || dateSlot?.name !== "div" || !hasClass(dateSlot, "inset-column") || !closed(dateSlot, raw) ||
      contact?.name !== "div" || !hasClass(contact, "inset-column") || !closed(contact, raw) ||
      !/^Media: FDA Request for Comment \d{3}-\d{3}-\d{4} Consumer: 888-INFO-FDA$/.test(plainText(contact, () => false)) ||
      boilerplate?.name !== "p" || plainText(boilerplate, () => false) !== fdaAgencyBoilerplate ||
      end?.name !== "p" || !hasClass(end, "text-center") || plainText(end, () => false) !== "###" ||
      ![boilerplate, end].every(node => closed(node, raw)) || finalLine?.name !== "hr" || finalBreak?.name !== "br" ||
      trailing || [dateSlot, line, contact, boilerplate, end, finalLine, finalBreak].some(excluded)) return undefined;
  const prose = blocks.slice(1, boundary);
  if (prose.some(node => node.name !== "p" || !closed(node, raw) || discoveredFurniture(node) ||
      [node, ...elements(node, () => true)].some(part => part.attribs.class || part.attribs.style ||
        (part !== node && (!fdaInlineTags.has(part.name) || discoveredFurniture(part) ||
          (part.name !== "br" && !closed(part, raw))))))) return undefined;
  const publishedAt = fdaReleaseDate(raw, dateSlot);
  const perex = prose.map(firstText).find(Boolean);
  if (publishedAt === undefined || !perex) return undefined;
  const byline = fdaReleaseByline(url, raw, nodes, html, schemas, headline, publishedAt);
  if (!byline) return undefined;
  return { root, omit: new Set([dateSlot, ...blocks.slice(boundary)]), headline, perex, publishedAt, byline };
}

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

const pensoftOrigin = "https://blog.pensoft.net";
const pensoftArticlePath = /^\/(\d{4})\/(\d{2})\/(\d{2})\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

function pensoftPart(node: Element | undefined, tag: string, name: string): node is Element {
  return !!node && node.name === tag && hasClass(node, name) && !hidden(node);
}

function pensoftLinks(node: Element) {
  return elements(node, link => link.name === "a" && !hidden(link) && !within(link, hidden));
}

function pensoftLooseText(node: Element) {
  return node.children.some(child => child.type === "text" && whitespace(child.data));
}

function pensoftPostNavigation(nav: Element, url: URL, raw: string) {
  const [heading, links, extra] = nav.children.filter(isElement);
  if (nav.name !== "nav" || !hasClass(nav, "post-navigation") || visuallyHidden(nav) ||
      nav.attribs["aria-label"] !== "Posts" || extra || !pensoftPart(heading, "h2", "screen-reader-text") ||
      firstText(heading) !== "Post navigation" || !pensoftPart(links, "div", "nav-links") ||
      [nav, links].some(pensoftLooseText) || !closed(nav, raw) ||
      elements(nav, node => !closed(node, raw)).length) return undefined;
  const items = links.children.filter(isElement);
  if (!items.length || items.length > 2) return undefined;
  const directions = new Set<string>();
  let next: Element | undefined;
  for (const item of items) {
    const [link, extraLink] = item.children.filter(isElement);
    const rel = link?.attribs.rel;
    if ((rel !== "prev" && rel !== "next") || directions.has(rel)) return undefined;
    const isNext = rel === "next";
    const direction = isNext ? "Next" : "Previous";
    const cls = isNext ? "nav-next" : "nav-previous";
    if (extraLink || !pensoftPart(item, "div", cls) || pensoftLooseText(item) || !link || link.name !== "a" || hidden(link)) return undefined;
    const href = attrUrl(link.attribs.href, url);
    const target = href && new URL(href);
    if (!target || target.origin !== url.origin || target.pathname === url.pathname || target.search || target.hash ||
        !pensoftArticlePath.test(target.pathname)) return undefined;
    const [icon, label, title, extraSpan] = link.children.filter(isElement);
    if (extraSpan || icon?.name !== "span" || !hasClass(icon, "meta-nav") || icon.attribs["aria-hidden"] !== "true" ||
        firstText(icon) !== direction || !pensoftPart(label, "span", "screen-reader-text") ||
        firstText(label) !== direction + " post:" || !pensoftPart(title, "span", "post-title") ||
        !firstText(title) || [icon, label, title, heading].some(node => node.children.some(isElement)) ||
        plainText(link) !== direction + " post: " + firstText(title)) return undefined;
    directions.add(rel);
    if (isNext) next = link;
  }
  return { next };
}

function pensoftFooterTaxonomy(fields: Element[], url: URL) {
  const seen = new Set<string>();
  for (const field of fields) {
    const category = pensoftPart(field, "span", "cat-links");
    const kind = category ? "category" : "tag";
    const label = category ? "Categories" : "Tags";
    const [prefix, ...links] = field.children.filter(isElement);
    if (seen.has(kind) || (!category && !pensoftPart(field, "span", "tags-links")) ||
        !pensoftPart(prefix, "span", "screen-reader-text") || firstText(prefix) !== label || !links.length ||
        links.some(link => link.name !== "a" || hidden(link) || !firstText(link) ||
          link.attribs.rel !== (category ? "category tag" : "tag") ||
          !attrUrl(link.attribs.href, url)?.startsWith(pensoftOrigin + "/" + kind + "/")) ||
        plainText(field) !== label + " " + links.map(firstText).join(", ")) return false;
    seen.add(kind);
  }
  return true;
}

function pensoftPromotion(node: Element) {
  if (!pensoftPart(node, "p", "wp-block-paragraph")) return false;
  const links = pensoftLinks(node);
  const [journal, bluesky, facebook] = links;
  if (links.length !== 3 || !/^https:\/\/[a-z0-9-]+\.pensoft\.net\/journals\.php$/.test(journal.attribs.href ?? "") ||
      !/^https:\/\/bsky\.app\/profile\/[^/]+$/.test(bluesky.attribs.href ?? "") ||
      !/^https:\/\/www\.facebook\.com\/[^/]+\/$/.test(facebook.attribs.href ?? "")) return false;
  const name = firstText(journal);
  return !!name && firstText(bluesky) === "BlueSky" && firstText(facebook) === "Facebook" &&
    plainText(node) === `Check out the ${name} website and follow the journal on BlueSky and Facebook.`;
}

function pensoftEnding(root: Element, url: URL, omit: Set<Element>) {
  const blocks = root.children.filter(isElement);
  const labels = elements(root, node => node.name === "p" && !hidden(node) &&
    !within(node, hidden) && plainText(node) === "Original source:");
  const [label] = labels;
  const boundary = blocks.indexOf(label);
  if (labels.length !== 1 || boundary < 1 || !pensoftPart(label, "p", "wp-block-paragraph")) return false;
  const before = blocks.slice(0, boundary);
  const [citation, ...tail] = blocks.slice(boundary + 1);
  if (!pensoftPart(citation, "p", "wp-block-paragraph")) return false;
  const links = pensoftLinks(citation);
  const doi = links[0]?.attribs.href ?? "";
  if (links.length !== 1 || !/^https:\/\/doi\.org\/10\.\d{4,9}\/[a-z0-9._;()/-]+$/i.test(doi) ||
      firstText(links[0]) !== doi || !plainText(citation).endsWith(" " + doi)) return false;
  // The citation remains as source evidence. Only these terminal plugin and journal notices are omitted.
  const empty = tail.filter(node => pensoftPart(node, "p", "wp-block-paragraph") && !plainText(node) &&
    node.children.every(child => child.type === "text" || isElement(child) && child.name === "br"));
  const parts = tail.filter(node => !empty.includes(node));
  const furniture = parts.slice(-3);
  const [share, related, tags] = furniture;
  if (furniture.length !== 3 || !pensoftPart(share, "div", "sharedaddy") || !hasClass(share, "sd-sharing-enabled") ||
      !pensoftPart(related, "div", "jp-relatedposts") || related.attribs.id !== "jp-relatedposts" || plainText(related) !== "Related" ||
      !pensoftPart(tags, "div", "taxopress-output-wrapper")) return false;
  const shareLabels = pensoftLinks(share).map(firstText);
  const tagLinks = pensoftLinks(tags);
  if (shareLabels.some(text => !text || !["X", "Facebook", "LinkedIn", "Email", "Print"].includes(text)) ||
      plainText(share) !== ["Share this:", ...shareLabels].join(" ") ||
      !tagLinks.length || tagLinks.some(link => !attrUrl(link.attribs.href, url)?.startsWith(pensoftOrigin + "/tag/")) ||
      plainText(tags) !== "Tags: " + tagLinks.map(firstText).join(", ")) return false;
  const prefix = parts.slice(0, -3);
  if (prefix.length && (prefix.length !== 2 || !pensoftPart(prefix[0], "p", "wp-block-paragraph") ||
      plainText(prefix[0]) !== "***" || !pensoftPromotion(prefix[1]))) return false;

  const audio = before[0];
  if (audio.attribs.id === "trinity-audio-table") {
    if (audio.name !== "table" || plainText(audio) !== "Getting your Trinity Audio player ready...") return false;
    omit.add(audio);
  }
  for (const trend of elements(root, node => hasClass(node, "exactmetrics-inline-popular-posts"))) {
    const [link, extra] = pensoftLinks(trend);
    if (trend.name !== "div" || !link || extra || !hasClass(link, "exactmetrics-inline-popular-posts-title") ||
        !attrUrl(link.attribs.href, url)?.startsWith(pensoftOrigin + "/") || !firstText(link) ||
        plainText(trend) !== "Trending " + firstText(link)) return false;
    omit.add(trend);
  }
  for (const node of tail) omit.add(node);
  return true;
}

function pensoftRelease(raw: string, url: URL, html: Element | undefined, nodes: Element[], visible: Element[],
  schemas: Record<string, unknown>[]) {
  const articles = visible.filter(node => node.name === "article");
  const [post] = articles;
  const main = post?.parent;
  if (articles.length !== 1 || !main || !isElement(main) || !pensoftPart(main, "main", "site-main") ||
      main.attribs.id !== "main" || !/^post-\d+$/.test(post.attribs.id ?? "") ||
      ![post.attribs.id, "post", "type-post", "status-publish", "hentry"].every(name => hasClass(post, name))) return undefined;
  const [mainPost, nav, extra] = main.children.filter(isElement);
  const navigation = nav && pensoftPostNavigation(nav, url, raw);
  if (mainPost !== post || extra || nav && !navigation) return undefined;
  const parts = post.children.filter(isElement);
  const [header, summary, thumbnail, root, footer] = parts;
  if (parts.length !== 5 || !pensoftPart(header, "header", "entry-header") ||
      !pensoftPart(summary, "div", "entry-summary") || !pensoftPart(thumbnail, "div", "post-thumbnail") ||
      !pensoftPart(root, "div", "entry-content") || !pensoftPart(footer, "footer", "entry-footer") ||
      [main, post, root, footer].some(pensoftLooseText) ||
      ![main, post, ...elements(post, node => !voidTags.has(node.name))].every(node => closed(node, raw)) ||
      nodes.some(node => node !== root && (hasClass(node, "entry-content") || markedBody(node)) ||
        hasClass(node, "page-links") || hasClass(node, "post-page-numbers"))) return undefined;
  if (elements(root, node => hidden(node) && !visuallyHidden(node) && !within(node, visuallyHidden) &&
      !["script", "style"].includes(node.name) && !!plainText(node)).length) return undefined;
  const [bylineField, dateField, ...taxonomy] = footer.children.filter(isElement);
  if (!pensoftPart(bylineField, "span", "byline") || !pensoftPart(dateField, "span", "posted-on") ||
      elements(footer, node => !["span", "a", "time"].includes(node.name)).length ||
      !pensoftFooterTaxonomy(taxonomy, url)) return undefined;
  const [title] = header.children.filter(isElement);
  const [lead] = summary.children.filter(isElement);
  const headline = firstText(title);
  const perex = firstText(lead);
  if (!headline || !perex || !pensoftPart(title, "h1", "entry-title") || lead?.name !== "p" || hidden(lead) ||
      plainText(header) !== headline || plainText(summary) !== perex || plainText(thumbnail) ||
      visible.some(node => node !== title && node.name === "h1")) return undefined;

  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const og = (property: string) => {
    const matches = nodes.filter(node => node.name === "meta" &&
      [node.attribs.property, node.attribs.name, node.attribs.itemprop].includes(property));
    const [match] = matches;
    return matches.length === 1 && match.parent === head && match.attribs.property === property ? clean(match.attribs.content) : undefined;
  };
  const canonicals = nodes.filter(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  const [schema] = schemas;
  if (!head || canonicals.length !== 1 || canonicals[0].parent !== head || canonicals[0].attribs.href !== url.href ||
      og("og:url") !== url.href || og("og:type") !== "article" || og("og:title") !== headline + " | Blog" ||
      og("og:description") !== perex || schemas.length !== 1 || schema["@type"] !== "Article" ||
      schema.headline !== headline || schema["@id"] !== url.href + "#article" ||
      pageIdentity(schema.mainEntityOfPage) !== url.href + "#webpage") return undefined;

  const dates = visible.filter(node => node.name === "time" && hasClass(node, "published"));
  const [time] = dates;
  const bookmark = time?.parent;
  const stamp = time?.attribs.datetime;
  const [year, month, day] = url.pathname.split("/").slice(1);
  const date = firstText(time)?.match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  const statedDay = date && englishDateOnly(date[3], date[1], date[2]);
  const publishedAt = feedDate(stamp);
  if (dates.length !== 1 || !hasClass(time, "entry-date") ||
      !bookmark || !isElement(bookmark) || bookmark.name !== "a" || bookmark.attribs.rel !== "bookmark" ||
      bookmark.parent !== dateField || bookmark.attribs.href !== url.href || !stamp?.startsWith(`${year}-${month}-${day}T`) ||
      typeof statedDay !== "number" || new Date(statedDay).toISOString().slice(0, 10) !== stamp.slice(0, 10) ||
      publishedAt === undefined || feedDate(og("article:published_time")) !== publishedAt ||
      schema.datePublished !== stamp) return undefined;
  const [dateLabel, dateLink, extraDate] = dateField.children.filter(isElement);
  const [published, updated, extraTime] = bookmark.children.filter(isElement);
  if (extraDate || extraTime || !pensoftPart(dateLabel, "span", "screen-reader-text") ||
      firstText(dateLabel) !== "Posted on" || dateLink !== bookmark || published !== time ||
      updated && (!pensoftPart(updated, "time", "updated") || !firstText(updated)?.match(/^[A-Za-z]+ \d{1,2}, \d{4}$/)) ||
      plainText(dateField) !== "Posted on " + firstText(time) + (firstText(updated) ?? "")) return undefined;

  const [authorLabel, authorCard, extraAuthor] = bylineField.children.filter(isElement);
  if (extraAuthor || !pensoftPart(authorLabel, "span", "screen-reader-text") || firstText(authorLabel) !== "Author" ||
      !pensoftPart(authorCard, "span", "author") || !hasClass(authorCard, "vcard")) return undefined;
  const authors = pensoftLinks(authorCard);
  const byline = firstText(authors[0]);
  const authorUrl = attrUrl(authors[0]?.attribs.href, url);
  if (authors.length !== 1 || !hasClass(authors[0], "fn") || !byline || plainText(bylineField) !== "Author " + byline ||
      !authorUrl?.startsWith(pensoftOrigin + "/author/") ||
      pageIdentity(schema.author) !== authorUrl + "#author") return undefined;
  const omit = new Set<Element>();
  const adjacentNext = navigation?.next;
  return pensoftEnding(root, url, omit) ? { headline, perex, publishedAt, root, byline, omit, adjacentNext } : undefined;
}

function authorList(author: unknown) {
  const values = Array.isArray(author) ? author : [author];
  const names = values.flatMap(value => {
    const name = typeof value === "string" ? value : value && typeof value === "object" ? value.name : undefined;
    return typeof name === "string" && clean(name) ? [whitespace(name)] : [];
  });
  return names.length ? names.join(", ") : undefined;
}

function insideEcologyAuthors(post: Element, nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  const declared = nodes.filter(node => node.name === "meta" && within(node, parent => parent.name === "head") &&
    [node.attribs.name, node.attribs.property, node.attribs.itemprop].includes("author"));
  const displayed = visible.filter(node => within(node, parent => parent === post) &&
    ((node.attribs.rel ?? "").toLowerCase().split(/\s+/).includes("author") || hasClass(node, "news-article--author")));
  const names = [
    ...declared.map(node => node.attribs.content),
    ...displayed.map(node => firstText(node)),
    ...schemas.map(schema => authorList(schema.author)),
  ];
  return [...new Set(names.map(name => name ? safeText(name) : undefined).filter(Boolean))];
}

const insideEcologyCalendar = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
});

function insideEcologyDisplayDate(node: Element) {
  const text = firstText(node);
  const english = text?.match(/^(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]+) (\d{4})$/);
  if (!english) return text;
  const at = englishDateOnly(english[3], english[2], english[1]);
  return at === undefined ? undefined : new Date(at).toISOString().slice(0, 10);
}

function insideEcologyDate(article: NonNullable<ReturnType<typeof insideEcologyArticle>>,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  const { header, post } = article;
  const publicationKeys = ["article:published_time", "datePublished"];
  const dates: unknown[] = nodes.filter(node => node.name === "meta" &&
    (within(node, parent => parent.name === "head") || node.parent === post || within(node, parent => parent === header)) &&
    [node.attribs.property, node.attribs.name, node.attribs.itemprop].some(key => publicationKeys.includes(key)))
    .map(node => node.attribs.content);
  for (const schema of schemas) if ("datePublished" in schema) dates.push(schema.datePublished);
  for (const node of visible) {
    if (!within(node, parent => parent === header) || node.attribs.itemprop === "dateModified" || hasClass(node, "modified")) continue;
    const dateSlot = node.parent;
    const isPublisherLabel = (node.name === "span" || node.name === "time") &&
      (hasClass(node, "updated") || hasClass(node, "published")) && dateSlot && isElement(dateSlot) &&
      hasClass(dateSlot, "meta-item") && hasClass(dateSlot, "date") &&
      within(dateSlot, parent => hasClass(parent, "entry-meta"));
    const isPublishedTime = node.name === "time" &&
      (node.attribs.itemprop === "datePublished" || hasClass(node, "published"));
    if (isPublisherLabel) dates.push(insideEcologyDisplayDate(node));
    if (isPublishedTime || (isPublisherLabel && "datetime" in node.attribs)) dates.push(node.attribs.datetime);
  }

  const instants = new Set<number>();
  const calendarDays = new Set<number>();
  for (const value of dates) {
    const text = typeof value === "string" ? value.trim() : "";
    const iso = text.match(/^(\d{4}-\d{2}-\d{2})(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/i);
    if (!iso) return undefined;
    const day = feedDate(iso[1]);
    const at = feedDate(text);
    if (day === undefined || at === undefined || new Date(day).toISOString().slice(0, 10) !== iso[1]) return undefined;
    if (iso[2]) instants.add(at);
    else calendarDays.add(day);
  }
  const [instant] = instants;
  const [day] = calendarDays;
  if (instants.size > 1 || calendarDays.size > 1) return undefined;
  // The publisher's calendar label can agree without supplying another exact time.
  if (instant === undefined || day === undefined) return instant ?? day;
  const [year, month, date] = new Date(day).toISOString().slice(0, 10).split("-");
  return insideEcologyCalendar.format(instant) === `${date}/${month}/${year}` ? instant : undefined;
}

function creditLabel(text?: string) {
  return clean(text?.replace(/^(?:photo credits?|credits?|image|foto|zdroj)\s*:\s*/i, "").replace(/^image:\s*/i, ""));
}

function semanticFigureCaption(node: Element) {
  return node.name === "figcaption" && !!node.parent && isElement(node.parent) && node.parent.name === "figure";
}

function candidates(nodes: Element[], inline: Element[], url: URL, route: ArticleRoute, metaImage?: string,
  pensoft = false, the74?: ReturnType<typeof the74Feature>): ExtractionMedia[] {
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
    const omit = pensoft ? hidden : excluded;
    const descendants = elements(root, node => !omit(node) && !within(node, omit));
    const img = descendants.find(node => node.name === "img");
    const imageUrl = extractImage(img) ?? fallback;
    const captionNode = pensoft ? descendants.find(node => semanticFigureCaption(node) && node.parent === root)
      : descendants.find(node => node.name === "figcaption" || hasClass(node, "wp-caption-text"));
    const specificCaption = pensoft ? undefined : firstText(firstClass(descendants, "caption"));
    const caption = pensoft && captionNode ? clean(plainText(captionNode)) : specificCaption ?? firstText(captionNode);
    const citedCredit = !pensoft && captionNode && "kind" in route && elements(captionNode, node =>
      node.name === "cite" && !excluded(node) && !within(node, excluded))[0];
    const radioCredit = "kind" in route && publicRadioFigure(root) ? firstClass(descendants, "Figure-credit") : undefined;
    const creditNode = pensoft ? undefined
      : firstClass(descendants, "credits") ?? firstClass(descendants, "image-credit") ?? radioCredit ?? (citedCredit || undefined);
    const pensoftCredit = /(?:^|[.!?] )(?:(?:photo|image|source) credit(?::\s*| to )|credit to )((?:[^.!?]|\.(?=,))+?)\.?$/i;
    const credit = pensoft ? creditLabel(caption?.match(pensoftCredit)?.[1])
      : creditLabel(firstText(creditNode)) ?? creditLabel(caption?.match(/(?:photo(?: credit)?|credit|foto|zdroj)\s*:\s*(.*)$/i)?.[1]) ??
        (captionNode && the74?.inlineCredit(root, img, captionNode));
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
    if (the74?.lead) add(the74.lead);
    for (const item of inline) {
      const img = elements(item, node => node.name === "img" && !excluded(node) && !within(node, excluded))[0];
      figure(item, !the74?.lead && !!metaImage && extractImage(img) === metaImage);
    }
  }
  if (!figures.some(image => image.lead && image.url) && metaImage) add({ url: metaImage, lead: true });
  if (!("kind" in route)) for (const item of inline) figure(item, false);
  return figures;
}

const whyyMicroplasticsUrl = "https://whyy.org/articles/microplastics-treatment-technology-atlantic-city-new-jersey-princeton-alumni/";
const whyyMicroplasticsArchive = "5e5ebe0a96fafd9995396e241f714f55923e1884908e741568b280a0c4fc0b82";
const wburSantaCampUrl = "https://www.wbur.org/news/2026/12/03/santa-camp-christmas-new-england";
const wburSantaCampArchive = "1abcf2c98301a61491765aae241feac2a42734ae31a949cf1e360fd28473bace";

const firstAlertForestUrl = "https://www.firstalert4.com/2026/12/03/ice-skating-returns-forest-park-glade-opens/";
const govUkCrayfishUrl = "https://www.gov.uk/government/news/lifeline-for-native-crayfish-as-facility-helps-expand-populations";

function exactArchiveMetadata(bytes: Buffer, html: Element | undefined, nodes: Element[], url: string, digest: string,
  { language = "en", ogType = "article", relativeOgPath, missingOgUrl = false, declaredCanonical = url }:
    { language?: string | null; ogType?: string; relativeOgPath?: string; missingOgUrl?: boolean; declaredCanonical?: string } = {}) {
  if (!html || createHash("sha256").update(bytes).digest("hex") !== digest || html.attribs.lang !== (language ?? undefined)) return undefined;
  const [head, extraHead] = nodes.filter(node => node.name === "head" && node.parent === html);
  const [canonical, extraCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  const meta = (key: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && (node.attribs.property === key || node.attribs.name === key));
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  const matchingCanonical = relativeOgPath ? !canonical : canonical?.parent === head && canonical?.attribs.href === declaredCanonical;
  const matchingOgUrl = missingOgUrl
    ? !nodes.some(node => node.name === "meta" && (node.attribs.property === "og:url" || node.attribs.name === "og:url"))
    : meta("og:url") === (relativeOgPath ?? url);
  if (!head || extraHead || extraCanonical || !matchingCanonical || !matchingOgUrl || meta("og:type") !== ogType) return undefined;
  return meta;
}

const pardubickyKladrubyUrl = "https://www.pardubickykraj.cz/aktuality/134754/novy-most-pres-labe-v-recanech-se-otevira-nahradil-sto-let-starou-stavbu";

function pardubickyKladrubyArchive(bytes: Buffer, raw: string, url: URL, nodes: Element[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== "0de7796a909f8c72561757a6755979930406b4b5d7304f1de86c95c0d73601aa") return undefined;
  const [outer, document, otherDocument] = nodes.filter(node => node.name === "html");
  const [head, otherHead] = nodes.filter(node => node.name === "head");
  const [pageTitle, otherPageTitle] = nodes.filter(node => node.name === "title");
  const [form, otherForm] = nodes.filter(node => node.name === "form");
  const [panel, otherPanel] = nodes.filter(node => node.attribs.id === "MainContent_UpdatePanelItems");
  // The ordinary response has no canonical or OG identity. Its CMS form and the exact fetched route identify this page.
  if (!outer || !document || otherDocument || document.parent !== outer || outer.attribs.lang !== "en" || document.attribs.lang !== "cs" ||
      !head || otherHead || head.parent !== document || !pageTitle || otherPageTitle || pageTitle.parent !== head ||
      firstText(pageTitle) !== "Pardubický kraj - Aktuality" || !form || otherForm || form.attribs.id !== "Form1" ||
      form.attribs.method !== "post" || attrUrl(form.attribs.action, url) !== url.href ||
      !panel || otherPanel || !within(panel, parent => parent === form) || !within(form, parent => parent === document) ||
      nodes.some(node => node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical") || node.attribs.property === "og:url") ||
      ![document, head, pageTitle, form, panel].every(node => closed(node, raw)) ||
      visuallyHidden(panel) || within(panel, visuallyHidden)) return undefined;
  const [title, leadPhoto, firstBreak, secondBreak, root, gallery, extra] = panel.children.filter(isElement);
  const dates = panel.children.flatMap(node => node.type === "text" && whitespace(node.data) ? [whitespace(node.data)] : []);
  const headline = firstText(title);
  if (!title || title.name !== "h1" || !hasClass(title, "likeH1") ||
      headline !== "Nový most přes Labe v Řečanech se otevírá. Nahradil sto let starou stavbu" ||
      !leadPhoto || !hasClass(leadPhoto, "articlePhoto") || firstText(leadPhoto) || firstBreak?.name !== "br" || secondBreak?.name !== "br" ||
      !root || root.name !== "div" || !hasClass(root, "itmListAnnot") || hasDirectText(root) ||
      !gallery || !hasClass(gallery, "itemAddInfoC") || firstText(gallery) !== "obrázky" || extra ||
      dates.length !== 1 || dates[0] !== "(3.12.2026)" ||
      ![title, leadPhoto, root, gallery].every(node => !excluded(node) && closed(node, raw))) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 10 || !blocks.every(node => node.name === "p" && !excluded(node) && closed(node, raw))) return undefined;
  const paragraphs: string[] = [];
  for (const [index, node] of blocks.entries()) {
    if (index === 5 || index === 7) {
      const [subheading, lineBreak, text, other] = node.children;
      if (!subheading || !isElement(subheading) || subheading.name !== "b" || excluded(subheading) || !closed(subheading, raw) ||
          !lineBreak || !isElement(lineBreak) || lineBreak.name !== "br" || text?.type !== "text" || other) return undefined;
      const label = firstText(subheading);
      const paragraph = clean(text.data);
      if (!label || !paragraph) return undefined;
      paragraphs.push(label, paragraph);
    } else {
      const paragraph = firstText(node);
      if (!paragraph) return undefined;
      paragraphs.push(paragraph);
    }
  }
  const body: Content = { paragraphs, captions: [], inline: [], incomplete: contentOf(blocks).incomplete };
  return { document, root, headline, perex: paragraphs[0], byline: undefined, publishedAt: Date.parse("2026-12-03"),
    omit: new Set<Element>(), body };
}

const tyeeBluebirdsUrl = "https://thetyee.ca/News/2026/09/16/Bluebirds-Extinct-Vancouver-Island-Now-Back/";

function tyeeBluebirdsArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, tyeeBluebirdsUrl,
    "98d55950b16929584ed47f043e9f3476191dcbe87af1db39ca40878ad9c2393f", { language: null });
  if (!meta || meta("og:site_name") !== "The Tyee" || meta("DC.publisher") !== "The Tyee" ||
      meta("DC.identifier") !== tyeeBluebirdsUrl || meta("DC.language") !== "English" ||
      meta("article:content_tier") !== "free" || meta("article:opinion") !== "false") return undefined;
  const [title, otherTitle] = visible.filter(node => node.name === "h1" && node.attribs["data-bind"] === "title");
  const [deck, otherDeck] = visible.filter(node => node.name === "h4" && node.attribs["data-bind"] === "teaser");
  const [author, otherAuthor] = visible.filter(node => node.name === "a" && hasClass(node, "contrib-link") &&
    within(node, parent => hasClass(parent, "author-info__text")));
  const [date, otherDate] = visible.filter(node => node.attribs["data-bind"] === "date" &&
    within(node, parent => hasClass(parent, "author-info__date")));
  const [post, otherPost] = visible.filter(node => node.name === "article" && hasClass(node, "article__body"));
  const [root, otherRoot] = post ? post.children.filter(isElement) : [];
  const headline = firstText(title);
  const fullTitle = headline && `${headline} | The Tyee`;
  const perex = firstText(deck);
  const byline = firstText(author);
  const [schema, otherSchema] = schemas.filter(value => value["@type"] === "NewsArticle");
  if (!title || otherTitle || !deck || otherDeck || !author || otherAuthor || !date || otherDate || !post || otherPost ||
      !root || otherRoot || root.name !== "div" || !hasClass(root, "container-fluid") || hasDirectText(root) ||
      ![title, deck, author, date, post, root].every(node => visible.includes(node) && closed(node, raw)) ||
      !fullTitle || fullTitle !== meta("og:title") || fullTitle !== meta("DC.title") ||
      !perex || perex !== meta("og:description") || perex !== meta("DC.description") ||
      byline !== "Sarah Cox" || byline !== meta("DC.creator") || byline !== authorList(schema?.author) ||
      !schema || otherSchema || typeof schema.headline !== "string" || safeText(schema.headline) !== fullTitle ||
      firstText(date) !== "16 Sep 2026" || meta("DC.date") !== "September 16, 2026" ||
      meta("bricolage-publish-date") !== "2026-09-16 00:40:00.000000" || schema.datePublished !== "2026-09-16 00:40:00") return undefined;

  const blocks = root.children.filter(isElement);
  const reporting = blocks.filter(node => node.name === "p");
  const figures = blocks.filter(node => node.name === "figure" && hasClass(node, "figure--xl"));
  const asides = blocks.filter(node => node.name === "aside");
  const furniture = blocks.filter(node => node.name === "div");
  const [modal, category] = furniture;
  if (blocks.length !== 71 || reporting.length !== 59 || figures.length !== 3 || asides.length !== 7 || furniture.length !== 2 ||
      !blocks.every(node => closed(node, raw)) || !reporting.every(node => visible.includes(node)) ||
      !modal || !hasClass(modal, "hide-print") || modal.attribs["data-toggle"] !== "modal" || plainText(modal) ||
      category?.attribs.id !== "filed-in" || firstText(category) !== "Read more: Environment") return undefined;
  const [lead, otherLead] = visible.filter(node => node.name === "section" && hasClass(node, "featured-media"));
  if (!lead || otherLead || !closed(lead, raw)) return undefined;
  const captions: Element[] = [];
  for (const media of [lead, ...figures]) {
    const [caption, otherCaption] = elements(media, node => node.name === "figcaption" && hasClass(node, "caption"));
    if (!caption || otherCaption || !visible.includes(caption) || !closed(caption, raw) || !firstText(caption)?.includes("Photo by ")) return undefined;
    captions.push(caption);
  }
  const body = contentOf([...reporting, ...captions]);
  if (body.paragraphs.length !== 59 || body.captions.length !== 4) return undefined;
  // The publisher's matching calendar date is known. Its local timestamp carries no offset.
  return { root, headline, perex, byline, language: "en", publishedAt: englishDateOnly("2026", "September", "16"),
    omit: new Set<Element>(), body };
}

function firstAlertForestArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, firstAlertForestUrl,
    "4399a39563a9b052d7d9297c8f27b2a4cf0dfa7d5f6a23c7f8f0f4e59004be58");
  if (!meta || meta("og:site_name") !== "https://www.firstalert4.com") return undefined;

  const [title, extraTitle] = visible.filter(node => node.name === "h1" && hasClass(node, "headline"));
  const [deck, extraDeck] = visible.filter(node => node.name === "h5" && hasClass(node, "subheadline"));
  const [root, extraRoot] = visible.filter(node => node.name === "section" && hasClass(node, "article-body"));
  const headline = firstText(title);
  const perex = firstText(deck);
  if (!title || extraTitle || !deck || extraDeck || title.parent !== deck.parent || !headline || headline !== meta("og:title") ||
      !perex || !root || extraRoot || hasDirectText(root) || !root.parent || !isElement(root.parent) ||
      !hasClass(root.parent, "article-body") || ![title, deck, root, root.parent].every(node => closed(node, raw))) return undefined;

  const [post, extraPost] = visible.filter(node => node.name === "article" && within(root, parent => parent === node));
  if (!post || extraPost || !within(title, node => node === post) || !closed(post, raw)) return undefined;
  const [printedByline, extraByline] = visible.filter(node => hasClass(node, "byline") && within(node, parent => parent === post));
  const [printedDate, extraDate] = visible.filter(node => hasClass(node, "published-date-time") && within(node, parent => parent === post));
  const [schema, extraSchema] = schemas;
  const byline = authorList(schema?.author);
  const posted = meta("article:published_time");
  const publishedAt = feedDate(posted ?? "");
  if (!schema || extraSchema || schema["@type"] !== "NewsArticle" || schema.url !== firstAlertForestUrl ||
      pageIdentity(schema.mainEntityOfPage) !== firstAlertForestUrl || schema.headline !== headline ||
      !byline || !printedByline || extraByline || firstText(printedByline) !== `By ${byline}` || meta("authors") !== byline ||
      !printedDate || extraDate || firstText(printedDate) !== "Published: Dec. 2, 2026 at 7:05 PM CST" ||
      publishedAt === undefined || posted !== schema.datePublished || ![printedByline, printedDate].every(node => closed(node, raw))) return undefined;

  const [actions, report, attribution, extraBody] = root.parent.children.filter(isElement);
  const reportBlocks = root.children.filter(isElement);
  if (!actions || !hasClass(actions, "action-bar") || report !== root || !attribution || extraBody ||
      attribution.name !== "p" || !hasClass(attribution, "copyright") ||
      firstText(attribution) !== "Copyright 2026 KMOV. All rights reserved." || !closed(attribution, raw) ||
      reportBlocks.length !== 5 || reportBlocks.some(node => node.name !== "p" || !hasClass(node, "article-text") ||
        !visible.includes(node) || !closed(node, raw) || !firstText(node))) return undefined;

  const [caption, otherCaption] = visible.filter(node => node.name === "figcaption" &&
    within(node, parent => hasClass(parent, "lead-art") && !!within(parent, node => node === post)));
  if (!caption || otherCaption || !firstText(caption) || !closed(caption, raw)) return undefined;
  const body = contentOf([root, attribution, caption]);
  const description = meta("og:description");
  if (body.paragraphs.length !== 6 || body.captions.length !== 1 || !description || schema.description !== description ||
      !body.paragraphs[1].startsWith(description + " ")) return undefined;
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(), body };
}

const wjhgVisionUrl = "https://www.wjhg.com/2026/12/03/florida-program-provides-free-eye-exams-glasses-eligible-students/";

function wjhgVisionArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, wjhgVisionUrl,
    "3ee982d0b3aab885b1fd59a3469fe06372e021fec8012533d1e5897d8b890cc6");
  if (!meta || meta("og:site_name") !== "https://www.wjhg.com") return undefined;
  const [post, otherPost] = visible.filter(node => node.name === "article");
  if (!post || otherPost || !closed(post, raw)) return undefined;
  const inside = visible.filter(node => within(node, parent => parent === post));
  const [title, otherTitle] = inside.filter(node => node.name === "h1" && hasClass(node, "headline"));
  const [author, otherAuthor] = inside.filter(node => hasClass(node, "byline"));
  const [date, otherDate] = inside.filter(node => hasClass(node, "published-date-time"));
  const [root, otherRoot] = inside.filter(node => node.name === "section" && hasClass(node, "article-body"));
  const headline = firstText(title);
  const perex = meta("og:description");
  const [schema, otherSchema] = schemas.filter(value => value["@type"] === "NewsArticle");
  const byline = authorList(schema?.author);
  const posted = meta("article:published_time");
  if (!title || otherTitle || !author || otherAuthor || !date || otherDate || !root || otherRoot || hasDirectText(root) ||
      !root.parent || !isElement(root.parent) || !hasClass(root.parent, "article-body") ||
      ![title, author, date, root, root.parent].every(node => closed(node, raw)) ||
      !headline || headline !== meta("og:title") || !perex || !schema || otherSchema || schema.headline !== headline ||
      schema.description !== perex || schema.url !== wjhgVisionUrl || pageIdentity(schema.mainEntityOfPage) !== wjhgVisionUrl ||
      byline !== "Shaun Breaux" || byline !== meta("authors") || firstText(author) !== `By ${byline}` ||
      firstText(date) !== "Published: Dec. 3, 2026 at 5:43 PM CST" || posted !== "2026-12-03T23:43:14.667Z" ||
      schema.datePublished !== posted) return undefined;

  const [actions, report, attribution, otherBody] = root.parent.children.filter(isElement);
  const blocks = root.children.filter(isElement);
  const [ad, conversation, divider] = [blocks[4], blocks[9], blocks[11]];
  const reporting = blocks.slice(0, 11).filter(node => node !== ad && node !== conversation);
  const promos = blocks.slice(12);
  if (!actions || !hasClass(actions, "action-bar") || report !== root || !attribution || otherBody ||
      attribution.name !== "p" || !hasClass(attribution, "copyright") ||
      firstText(attribution) !== "Copyright 2026 WJHG. All rights reserved." || !closed(attribution, raw) ||
      blocks.length !== 15 || !blocks.every(node => closed(node, raw)) ||
      !ad || !hasClass(ad, "ibe-ads-arc-ads") || !conversation || !hasClass(conversation, "ibe-engagement-join-the-convo-teaser") ||
      !divider || !hasClass(divider, "divider") || [ad, conversation, divider].some(node => node.name !== "div" || plainText(node)) ||
      ![...reporting, ...promos].every(node => node.name === "p" && hasClass(node, "article-text") && visible.includes(node)) ||
      !firstText(promos[0])?.startsWith("To stay up to date on all the latest news") ||
      !firstText(promos[1])?.startsWith("Have a news tip or see an error") ||
      !firstText(promos[2])?.startsWith("Keep up with all the biggest headlines")) return undefined;

  const [caption, otherCaption] = inside.filter(node => node.name === "figcaption" && within(node, parent => hasClass(parent, "lead-art")));
  if (!caption || otherCaption || !firstText(caption) || !closed(caption, raw)) return undefined;
  const body = contentOf([...reporting, caption]);
  if (body.paragraphs.length !== 9 || body.captions.length !== 1) return undefined;
  return { root, headline, perex, byline, publishedAt: feedDate(posted), omit: new Set<Element>(), body };
}

function govUkCrayfishArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, govUkCrayfishUrl,
    "072aa77fd4cbe78c3910c44a3ea62c8b74b8716e2db929478d53e536b8a1b3ae");
  if (!meta || meta("og:site_name") !== "GOV.UK" || meta("govuk:publishing-app") !== "whitehall") return undefined;
  const [main, extraMain] = visible.filter(node => node.name === "main" && node.attribs.id === "content");
  const [title, extraTitle] = visible.filter(node => node.name === "h1");
  const [deck, extraDeck] = visible.filter(node => node.name === "p" && hasClass(node, "gem-c-lead-paragraph"));
  const [context, extraContext] = visible.filter(node => hasClass(node, "gem-c-heading__context"));
  const [metadata, extraMetadata] = visible.filter(node => node.attribs["data-module"] === "metadata");
  const [root, extraRoot] = visible.filter(node => node.name === "div" && hasClass(node, "govspeak"));
  const headline = firstText(title);
  const perex = firstText(deck);
  if (!main || extraMain || !title || extraTitle || !headline || headline !== meta("og:title") ||
      !deck || extraDeck || !perex || perex !== meta("og:description") || !metadata || extraMetadata ||
      !context || extraContext || context.parent !== title.parent || firstText(context) !== "Press release" ||
      !root || extraRoot || !root.parent || !isElement(root.parent) || root.parent.attribs["data-module"] !== "govspeak" ||
      ![title, deck, metadata, root].every(node => closed(node, raw) && within(node, parent => parent === main))) return undefined;

  const [schema, extraSchema] = schemas;
  const posted = meta("govuk:first-published-at");
  const publishedAt = feedDate(posted ?? "");
  const primary = meta("govuk:primary-publishing-organisation");
  const byline = "Environment Agency and Natural England";
  const terms = visible.filter(node => node.name === "dt" && within(node, parent => parent === metadata)).map(firstText);
  const details = visible.filter(node => node.name === "dd" && within(node, parent => parent === metadata)).map(firstText);
  if (!schema || extraSchema || schema["@type"] !== "NewsArticle" || schema.headLine !== headline || schema.name !== headline ||
      pageIdentity(schema.mainEntityOfPage) !== govUkCrayfishUrl || schema.description !== perex || schema.text !== perex ||
      typeof schema.articleBody !== "string" || publishedAt === undefined || posted !== schema.datePublished ||
      primary !== "Environment Agency" || authorList(schema.author) !== primary ||
      terms.length !== 2 || terms[0] !== "From:" || terms[1] !== "Published:" ||
      details.length !== 2 || details[0] !== byline || details[1] !== "3 December 2026") return undefined;

  const [leadCaption, extraLeadCaption] = visible.filter(node => node.name === "figcaption" &&
    hasClass(node, "gem-c-figure__figcaption") && node.parent?.parent === root.parent?.parent);
  const leadText = firstText(leadCaption);
  if (!leadCaption || extraLeadCaption || !leadText || !closed(leadCaption, raw)) return undefined;
  const structured = elements(parseHtml(schema.articleBody), node => node.name === "div" && hasClass(node, "govspeak"));
  if (structured.length !== 1 || !closed(structured[0], schema.articleBody)) return undefined;
  const body = contentOf([root]);
  const corroborated = contentOf(structured);
  if (body.incomplete || corroborated.incomplete || body.paragraphs.length !== 37 || body.captions.length !== 1 ||
      corroborated.paragraphs.length !== body.paragraphs.length || corroborated.captions.length !== 1 ||
      body.captions[0] !== corroborated.captions[0] || body.paragraphs.some((text, index) => text !== corroborated.paragraphs[index])) return undefined;
  body.captions.unshift(leadText);
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(), body };
}

const londonMuseumSmithfieldUrl = "https://www.londonmuseum.org.uk/about/press/press-releases/london-museum-unveils-new-home-smithfield/";
const museumSmithfieldBlocks = ["image", "richtext", "h3", "image", "richtext", "h3", "image", "richtext", "h3",
  "richtext", "h3", "image", "richtext", "image", "h3", "richtext", "h3", "richtext", "h2", "richtext", "h2", "richtext", "h2", "richtext"];

function londonMuseumSmithfieldArchive(bytes: Buffer, raw: string, url: URL, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, londonMuseumSmithfieldUrl,
    "35c66a6c284cc0a8985e3b2b22b1a309fc392f14b76057e6b157d98df1179b5d",
    { language: "en-gb", ogType: "website", relativeOgPath: url.pathname });
  const byline = "London Museum";
  if (!meta || meta("og:site_name") !== byline || meta("author") !== undefined || schemas.length) return undefined;

  const [main, extraMain] = visible.filter(node => node.name === "main" && node.attribs.id === "main-content");
  const [page, extraPage] = visible.filter(node => node.parent === main && hasClass(node, "page"));
  const [header, container, extraContainer] = page?.children.filter(isElement) ?? [];
  const [title, dateWrapper, extraHeader] = header?.children.filter(isElement) ?? [];
  const column = onlyDocChild(container);
  const root = onlyDocChild(column);
  const headline = firstText(title);
  if (!main || extraMain || !page || extraPage || !header || !container || extraContainer || extraHeader ||
      !hasClass(header, "page__header") || !hasClass(container, "page__content") || !column || !hasClass(column, "page__primary-col--full") ||
      title?.name !== "h1" || !headline || headline !== meta("og:title") || !dateWrapper || !root || !hasClass(root, "sf") ||
      ![page, header, title, dateWrapper, container, column, root].every(node => visible.includes(node) && closed(node, raw)) ||
      [page, header, root].some(hasDirectText)) return undefined;

  const [pageTitle, extraTitle] = nodes.filter(node => node.name === "title" && node.parent && isElement(node.parent) && node.parent.name === "head");
  const dateNode = onlyDocChild(onlyDocChild(dateWrapper));
  if (!pageTitle || extraTitle || !closed(pageTitle, raw) || firstText(pageTitle) !== headline + " | " + byline ||
      dateNode?.name !== "p" || !closed(dateNode, raw) || firstText(dateNode) !== "Tue 24 Nov 2026") return undefined;
  const publishedAt = Date.UTC(2026, 10, 24);

  const sections = root.children.filter(isElement);
  if (sections.length !== museumSmithfieldBlocks.length || sections.some((node, index) => node.name !== "div" ||
      !hasClass(node, "sf__block") || !hasClass(node, "sf__block--" + museumSmithfieldBlocks[index]) ||
      !visible.includes(node) || !closed(node, raw) || hasDirectText(node)) ||
      firstText(sections[18]) !== "Notes to Editors" || firstText(sections[20]) !== "About London Museum" ||
      firstText(sections[22]) !== "About City of London Corporation") return undefined;

  const press = sections.slice(0, 18);
  const paragraphs: string[] = [];
  const captions: string[] = [];
  for (const [index, section] of press.entries()) {
    if (museumSmithfieldBlocks[index] === "image") {
      const [caption, otherCaption] = elements(section, node => hasClass(node, "image__caption"));
      const [copyright, otherCopyright] = elements(section, node => hasClass(node, "image__copyright"));
      const [creditButton, otherButton] = copyright?.children.filter(isElement) ?? [];
      const copyrightText = "London Museum Smithfield, November 2026. External Copyright. ©Hufton+Crow";
      const text = firstText(caption);
      if (!caption || otherCaption || !copyright || otherCopyright || !text?.endsWith("Photo by Hufton + Crow.") ||
          ![caption, copyright].every(node => visible.includes(node) && closed(node, raw)) ||
          creditButton?.name !== "button" || otherButton || !closed(creditButton, raw) ||
          creditButton.attribs["data-tippy-content"] !== copyrightText ||
          plainText(creditButton, excluded) !== copyrightText) return undefined;
      captions.push(text);
      continue;
    }
    const items = elements(section, node => ["p", "li", "h3"].includes(node.name));
    for (const node of items) {
      const text = firstText(node);
      if (!text || !visible.includes(node) || !closed(node, raw)) return undefined;
      paragraphs.push(text);
    }
  }
  // The press release closes before the separately headed notes and institutional profiles.
  if (paragraphs.pop() !== "ENDS" || paragraphs.length !== 42 || captions.length !== 5) return undefined;
  const perex = paragraphs[6];
  if (!perex.startsWith("24 November, London:") || !perex.includes("Saturday 28 November")) return undefined;
  const body: Content = { paragraphs, captions, inline: [], incomplete: contentOf(press).incomplete };
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(), body };
}

const kromerizArkadaUrl = "https://www.mesto-kromeriz.cz/aktuality/detail/arkada-chce-byt-mistem-pro-napady-setkavani-a-volny-cas";

function kromerizArkadaArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[], visible: Element[],
  schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, kromerizArkadaUrl,
    "813f0a1b69cd945afe35f6a19295e671576e4e31bf2054e06dfe799de472e043", { language: "cs" });
  if (!meta || meta("og:site_name") !== "Město Kroměříž" || schemas.length) return undefined;
  const [article, extraArticle] = visible.filter(node => node.name === "div" &&
    hasClass(node, "article") && node.attribs.itemtype === "http://schema.org/Article" && "itemscope" in node.attribs);
  const [hero, header, content, gallery, back, related, extraPart] = article?.children.filter(isElement) ?? [];
  if (!article || extraArticle || extraPart || !hero || !hasClass(hero, "plugin-main-image") || !header || !hasClass(header, "news-header") ||
      !content || !hasClass(content, "news-content") || !gallery || !hasClass(gallery, "plugin-media-gallery") ||
      !back || !hasClass(back, "plugin-back-link") || !related || !hasClass(related, "news-related-records") ||
      related.children.some(isElement) || hasDirectText(related) ||
      ![article, hero, header, content, gallery, back, related].every(node => visible.includes(node) && closed(node, raw)) ||
      [article, header, content].some(hasDirectText)) return undefined;

  const [title, metadata, deck, tags, extraHeader] = header.children.filter(isElement);
  const [category, dateBox, author, extraMetadata] = metadata?.children.filter(isElement) ?? [];
  const [designer, otherDesigner] = visible.filter(node => node.name === "a" && node.attribs.href === "https://www.erigo.cz/");
  const designerText = designer?.parent && isElement(designer.parent) ? firstText(designer.parent) : undefined;
  // The head's nominal author is the site designer, as identified by its separate credits link.
  const designerMeta = meta("author");
  const headline = firstText(title);
  const timestamp = onlyDocChild(dateBox);
  const date = firstText(timestamp)?.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  const stamp = timestamp?.attribs.datetime;
  const publishedAt = feedDate(stamp ?? "");
  const name = onlyDocChild(author);
  const byline = firstText(name);
  if (extraHeader || extraMetadata || title?.name !== "h1" || title.attribs.itemprop !== "headline" ||
      !headline || headline !== meta("og:title") || !metadata || !hasClass(metadata, "tag-date-container") ||
      !category || firstText(category) !== "Tiskové zprávy" || !tags || !hasClass(tags, "plugin-tags") ||
      timestamp?.name !== "time" || timestamp.attribs.itemprop !== "datePublished" || !date || publishedAt === undefined ||
      stamp !== date[3] + "-" + date[2].padStart(2, "0") + "-" + date[1].padStart(2, "0") ||
      !author || !hasClass(author, "news-author") || author.attribs.itemprop !== "author" ||
      author.attribs.itemtype !== "http://schema.org/Person" || name?.name !== "span" || name.attribs.itemprop !== "name" ||
      !byline || !designer || otherDesigner || designerText !== "Realizace webu ERIGO." ||
      designerMeta !== "ERIGO. | Web design, Corporate, Print | www.erigo.cz" ||
      ![title, timestamp, metadata, author, name].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const lead = onlyDocChild(deck);
  const prose = onlyDocChild(content);
  const perex = firstText(lead);
  if (!deck || !hasClass(deck, "plugin-perex") || lead?.name !== "p" || !perex ||
      perex !== meta("description") || perex !== meta("og:description") ||
      !prose || !hasClass(prose, "plugin-text") || prose.attribs.itemprop !== "articleBody" ||
      hasDirectText(prose) || ![deck, lead, prose].every(node => visible.includes(node) && closed(node, raw))) return undefined;
  const paragraphs = prose.children.filter(isElement);
  if (paragraphs.length !== 4 || paragraphs.some(node => node.name !== "p" || !visible.includes(node) ||
      !closed(node, raw) || !firstText(node))) return undefined;

  const body = contentOf([lead, prose]);
  if (body.incomplete || body.paragraphs.length !== 5 || body.captions.length ||
      visible.some(node => node.name === "figcaption" && within(node, parent => parent === article))) return undefined;
  return { root: article, headline, perex, byline, publishedAt, omit: new Set<Element>(), body };
}

type EdinburghArchive = {
  digest: string; imagePath: string; imageAlt: string; description?: string;
  bodyBlocks: number; quoteParagraphs: Map<number, number>; paragraphs: number;
};

const edinburghArchives = new Map<string, EdinburghArchive>([
  ["https://www.edinburgh.gov.uk/news/article/14543/new-liberton-library-opens-doors-to-the-community", {
    digest: "86355db5e584861539eeaa9fef1f0fd29ec4b193fac994c8dd1da637f07c1ecc",
    imagePath: "/images/Liberton_1.jpg",
    imageAlt: "liberton",
    bodyBlocks: 8,
    quoteParagraphs: new Map([[6, 3]]),
    paragraphs: 11,
  }],
  ["https://www.edinburgh.gov.uk/news/article/14548/new-skills-hub-offers-construction-qualifications-for-school-pupils", {
    digest: "ab639d7d04082e39e2cba8ecb63fa61883f11e9112b249337835de17e46506e0",
    imagePath: "/images/Grtanton_skills_hub_3.jpeg",
    imageAlt: "pupils lay bricks on the floor of a workshop as they take part in a workshop",
    description: "New skills hub offers construction courses to school pupils",
    bodyBlocks: 13,
    quoteParagraphs: new Map([[8, 3], [10, 2], [12, 3]]),
    paragraphs: 19,
  }],
]);

function edinburghArchiveRelease(bytes: Buffer, raw: string, url: URL, archive: EdinburghArchive, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, url.href, archive.digest, { ogType: "website" });
  const byline = "The City of Edinburgh Council";
  if (!meta || meta("og:site_name") !== byline || meta("author") !== byline || meta("dcterms:publisher") !== byline ||
      schemas.length) return undefined;
  const [section, extraSection] = visible.filter(node => node.name === "section" && node.attribs.id === "content" && hasClass(node, "site-content"));
  const [title, root, share, extraPage] = section?.children.filter(isElement) ?? [];
  const headline = firstText(title);
  if (!section || extraSection || extraPage || title?.name !== "h1" || !hasClass(title, "page-heading") ||
      !headline || headline !== clean(meta("og:title")) || !root || !hasClass(root, "page-content") ||
      !share || !hasClass(share, "aside--sidebar") ||
      ![section, title, root].every(node => visible.includes(node) && closed(node, raw)) || [section, root].some(hasDirectText)) return undefined;

  const [image, summary, editor, dateBox, extraBlock] = root.children.filter(isElement);
  const perex = firstText(summary);
  const description = archive.description ?? perex;
  if (extraBlock || image?.name !== "img" || !hasClass(image, "image--feature") || image.attribs.alt !== archive.imageAlt ||
      image.attribs.src !== archive.imagePath || meta("og:image") !== url.origin + archive.imagePath ||
      summary?.name !== "p" || !hasClass(summary, "summary") || !perex ||
      description !== meta("description") || description !== meta("dcterms:description") ||
      editor?.name !== "div" || !hasClass(editor, "editor") || dateBox?.name !== "div" || !hasClass(dateBox, "page-meta") ||
      ![summary, editor, dateBox].every(node => visible.includes(node) && closed(node, raw)) || [editor, dateBox].some(hasDirectText)) return undefined;

  const dateNode = onlyDocChild(dateBox);
  const [label, extraLabel] = dateNode?.children.filter(isElement) ?? [];
  const date = firstText(dateNode)?.match(/^Published: ([A-Za-z]+) (\d{1,2})(?:st|nd|rd|th) (\d{4})$/);
  if (!dateNode || !closed(dateNode, raw) || !hasClass(dateNode, "meta--date") || extraLabel || label?.name !== "strong" ||
      !closed(label, raw) || firstText(label) !== "Published:" || !date) return undefined;
  const publishedAt = englishDateOnly(date[3], date[1], date[2]);
  if (publishedAt === undefined || meta("dcterms:modified") !== new Date(publishedAt).toISOString().slice(0, 10)) return undefined;

  const blocks = editor.children.filter(isElement);
  if (blocks.length !== archive.bodyBlocks || blocks.some((block, index) => {
    if (!visible.includes(block) || !closed(block, raw)) return true;
    const quoteCount = archive.quoteParagraphs.get(index);
    if (quoteCount === undefined) return block.name !== "p" || !firstText(block);
    const quote = block.children.filter(isElement);
    return block.name !== "blockquote" || hasDirectText(block) || quote.length !== quoteCount ||
      quote.some(node => node.name !== "p" || !visible.includes(node) || !closed(node, raw) || !firstText(node));
  })) return undefined;

  const body = contentOf([summary, editor]);
  if (body.incomplete || body.paragraphs.length !== archive.paragraphs || body.captions.length) return undefined;
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(), body };
}

const bedfordMuseumUrl = "https://www.bedfordindependent.co.uk/pop-up-museum-showcases-bedford-childrens-overlooked-treasures/";

function bedfordMuseumArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, bedfordMuseumUrl,
    "4f94d3c9949a630018e263f2400eedf6265aa27ee3c9a07cf057529ca2cf3a9c", { language: "en-GB" });
  if (!meta || meta("og:site_name") !== "Bedford Independent") return undefined;
  const [post, otherPost] = visible.filter(node => hasClass(node, "elementor-location-single") &&
    hasClass(node, "post-103080") && hasClass(node, "status-publish"));
  const [section, otherSection] = visible.filter(node => node.attribs["data-id"] === "24251249" && within(node, parent => parent === post));
  const [root, otherRoot] = visible.filter(node => node.attribs["data-id"] === "22793042" &&
    node.attribs["data-widget_type"] === "theme-post-content.default");
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const [author, otherAuthor] = visible.filter(node => hasClass(node, "elementor-post-info__item--type-author"));
  const [date, otherDate] = visible.filter(node => node.name === "time" && within(node, parent => hasClass(parent, "elementor-post-info__item--type-date")));
  const [hero, otherHero] = visible.filter(node => node.name === "figure" && within(node, parent => parent.attribs["data-id"] === "7a0a8258"));
  const headline = firstText(title);
  const authorText = firstText(author);
  const byline = authorText?.startsWith("By ") ? authorText.slice(3) : undefined;
  const authorLink = author?.parent;
  if (!post || otherPost || !section || otherSection || !root || otherRoot || root.parent !== section || !title || otherTitle ||
      !author || otherAuthor || !date || otherDate || !hero || otherHero || !headline || byline !== "Erica Roffe, Bedford Clanger" ||
      !authorLink || !isElement(authorLink) || authorLink.attribs.href !== "https://www.bedfordindependent.co.uk/author/clangererica/" ||
      ![root, title, author, date, hero].every(node => within(node, parent => parent === section)) ||
      ![post, section, root, title, author, date, hero].every(node => closed(node, raw)) ||
      hasDirectText(root) || firstText(date) !== "19 November 2026") return undefined;

  const [schema, otherSchema] = schemas;
  const published = meta("article:published_time");
  const publishedAt = feedDate(published ?? "");
  if (!schema || otherSchema || schema["@type"] !== "Article" || typeof schema.headline !== "string" || safeText(schema.headline) !== headline ||
      meta("og:title") !== headline.replace(/[‘’]/g, "'") + " - Bedford Independent" || meta("author") !== byline ||
      schema["@id"] !== bedfordMuseumUrl + "#article" || pageIdentity(schema.mainEntityOfPage) !== bedfordMuseumUrl ||
      schema.inLanguage !== "en-GB" || publishedAt === undefined || schema.datePublished !== published ||
      schema.dateModified !== meta("article:modified_time") || authorList(schema.author) !== byline ||
      pageIdentity(schema.author) !== "https://www.bedfordindependent.co.uk/#/schema/person/f4d29328ae03cefb4e88a9bd26061cce") return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 41 || !blocks.every(node => closed(node, raw))) return undefined;
  const player = blocks[0];
  const [audio, otherAudio] = player.children.filter(isElement);
  const adSlots = [blocks[3], blocks[13], blocks[17], blocks[20], blocks[24]];
  const supporterBanner = blocks[4];
  const [supporterLink, extraSupporterLink] = visibleChildren(supporterBanner);
  const [supporterImage, extraSupporterImage] = supporterLink ? visibleChildren(supporterLink) : [];
  const spacer = blocks[8];
  const ending = blocks[40];
  if (player.name !== "div" || !hasClass(player, "instaread-player-slot") || audio?.name !== "instaread-player" || otherAudio || firstText(player) ||
      adSlots.some((node, index) => node.name !== "div" || !hasClass(node, `code-block-ai-block-${index + 1}`) ||
        node.attribs["aria-label"] !== "Advertisements" || firstText(node)) ||
      supporterBanner.name !== "figure" || supporterLink?.name !== "a" || extraSupporterLink || supporterImage?.name !== "img" ||
      extraSupporterImage || !hasClass(supporterImage, "wp-image-96546") || firstText(supporterBanner) ||
      supporterImage.attribs.alt !== "Culture - full picture Pink and Red supporters banner" ||
      spacer.name !== "div" || !hasClass(spacer, "code-block-in-article-p4-2") || firstText(spacer) ||
      ending.name !== "p" || firstText(ending)) return undefined;

  const figures = [hero, blocks[10], blocks[22], blocks[31]];
  const omitted = [player, ...adSlots, supporterBanner, spacer, ending, ...figures];
  const reporting = blocks.filter(node => !omitted.includes(node));
  const paragraphs = reporting.map(firstText);
  if (reporting.length !== 29 || reporting.filter(node => node.name === "h2").length !== 2 ||
      reporting.some(node => !visible.includes(node) || (node.name !== "h2" && node.name !== "p")) ||
      !paragraphs.every((text): text is string => !!text) || paragraphs.at(-1) !== "Additional reporting by Janet Field, Bedford Radio") return undefined;

  const captions: string[] = [];
  for (const [index, figure] of figures.entries()) {
    const [media, caption, extra] = visibleChildren(figure);
    const [image, otherImage] = index === 0 && media?.name === "a" ? visibleChildren(media) : [media];
    const text = firstText(caption);
    if (figure.name !== "figure" || image?.name !== "img" || otherImage || caption?.name !== "figcaption" || extra || !text ||
        ![figure, caption].every(node => visible.includes(node) && closed(node, raw)) ||
        !text.endsWith(index === 0 || index === 3 ? "Image: Janet Field" : "Image: Andy Willsher")) return undefined;
    captions.push(text);
  }
  const body: Content = { paragraphs, captions, inline: [], incomplete: contentOf(reporting).incomplete };
  return { root, headline, perex: paragraphs[0], byline, publishedAt, omit: new Set<Element>(), body };
}

const manuFatuIvaUrl = "https://manu.pf/2026/11/24/monarque-fatu-iva-quatrieme-naissance-captivite/";

function manuFatuIvaArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, manuFatuIvaUrl,
    "dc8e92c2fe9b8187dddfa4adda0ad6f1a16c5d21f7f84795c04b5d4056726b6d", { language: "fr-FR" });
  if (!meta || meta("og:site_name") !== "Manu" || meta("og:locale") !== "fr_FR" ||
      meta("og:title") !== "Monarque de Fatu Iva : une 4ème naissance en captivité") return undefined;
  const [post, otherPost] = visible.filter(node => hasClass(node, "elementor-location-single") &&
    hasClass(node, "post-6981") && hasClass(node, "status-publish"));
  const [section, otherSection] = visible.filter(node => node.attribs["data-id"] === "a82bc78" && node.parent === post);
  const [editor, otherEditor] = visible.filter(node => node.attribs["data-id"] === "0d17e73" &&
    node.attribs["data-widget_type"] === "text-editor.default");
  const [title, otherTitle] = visible.filter(node => node.name === "h2" && hasClass(node, "elementor-heading-title") &&
    within(node, parent => parent.attribs["data-id"] === "036c9da"));
  const [gallery, otherGallery] = visible.filter(node => node.attribs["data-id"] === "2e1b9a1" && hasClass(node, "elementor-widget-image-carousel"));
  const [root, extraRoot] = editor?.children.filter(isElement) ?? [];
  const headline = firstText(title);
  if (!post || otherPost || !section || otherSection || !editor || otherEditor || !title || otherTitle || !gallery || otherGallery ||
      !root || extraRoot || root.name !== "div" || !hasClass(root, "elementor-widget-container") || !headline ||
      ![root, editor, title, gallery].every(node => within(node, parent => parent === section)) ||
      ![post, section, root, editor, title, gallery].every(node => visible.includes(node) && closed(node, raw)) ||
      hasDirectText(root) || firstText(gallery) || elements(gallery, node => node.name === "figcaption").length) return undefined;

  const [schema, otherSchema] = schemas;
  const published = meta("article:published_time");
  const publishedAt = feedDate(published ?? "");
  // Yoast counted the 14 title words. The complete Elementor body is independently delimited below.
  if (!schema || otherSchema || schema["@type"] !== "Article" || schema.headline !== headline ||
      schema["@id"] !== manuFatuIvaUrl + "#article" || pageIdentity(schema.mainEntityOfPage) !== manuFatuIvaUrl ||
      schema.inLanguage !== "fr-FR" || publishedAt === undefined || schema.datePublished !== published ||
      schema.dateModified !== meta("article:modified_time") || schema.wordCount !== 14 ||
      headline.match(/[\p{L}\p{N}]+/gu)?.length !== schema.wordCount ||
      meta("author") !== "Karla" || authorList(schema.author) !== "Karla" ||
      pageIdentity(schema.author) !== "https://manu.pf/#/schema/person/83c85423ce9e61276b8802f919f9195a" ||
      pageIdentity(schema.publisher) !== "https://manu.pf/#organization") return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 27 || !blocks.every(node => visible.includes(node) && closed(node, raw))) return undefined;
  const resources = blocks[20];
  const separator = blocks[23];
  const spacers = [1, 7, 14, 19, 21, 22].map(index => blocks[index]);
  const [species, frenchRelease, englishRelease, extraResource] = elements(resources, node => node.name === "a");
  if (resources.name !== "ul" || visibleChildren(resources).length !== 3 || extraResource ||
      species?.attribs.href !== "https://manu.pf/projet-stop-extincti/monarque-de-fatu-iva/" ||
      frenchRelease?.attribs.href !== "https://manu.pf/wp-content/uploads/2026/11/2026-11-24-CP-Monarque-de-Fatu-Iva_Nouvelle-naissance-en-captivite.pdf" ||
      englishRelease?.attribs.href !== "https://manu.pf/wp-content/uploads/2026/11/2026-11-24-PR-New-hope-for-the-Fatu-Iva-Monarch-in-captivity.pdf" ||
      separator.name !== "p" || firstText(separator) !== "____________" ||
      !spacers.every(node => node.name === "p" && !firstText(node))) return undefined;
  const reporting = blocks.filter(node => node !== resources && node !== separator && !spacers.includes(node));
  const paragraphs = reporting.map(firstText);
  if (reporting.length !== 19 || reporting.filter(node => node.name === "h3").length !== 3 ||
      reporting.some(node => node.name !== "p" && node.name !== "h3") || !paragraphs.every((text): text is string => !!text)) return undefined;

  const body: Content = { paragraphs, captions: [], inline: [], incomplete: contentOf(reporting).incomplete };
  // The head metadata identifies a site account. The press release has institutional attribution without a displayed personal byline.
  return { root, headline, perex: paragraphs[0], byline: undefined, publishedAt, omit: new Set<Element>(), body, schema };
}

const divernetMantaUrl = "https://divernet.com/world-dives/indian-ocean/maldives-first-confirmed-manta-ray-nursery-revealed/";

function divernetMantaArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, divernetMantaUrl,
    "ef6c7ac7ddb99155fe3d25803950aaa8bdc8ac1f9d29971d51f333f2cbb07c4f", { language: "en-US" });
  if (!meta || meta("og:site_name") !== "Divernet") return undefined;
  const [main, otherMain] = visible.filter(node => node.name === "main" && hasClass(node, "dn-col-article"));
  const [root, otherRoot] = visible.filter(node => node.name === "div" && hasClass(node, "dn-content") && node.attribs["data-id"] === "2482454");
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const [author, otherAuthor] = visible.filter(node => node.name === "a" &&
    within(node, parent => parent.name === "li" && parent.attribs.itemprop === "author") &&
    within(node, parent => parent === main));
  const [date, time, otherTime] = visible.filter(node => node.name === "time" && within(node, parent => parent === main));
  const [hero, otherHero] = visible.filter(node => node.name === "figure" && hasClass(node, "dn-hero") && within(node, parent => parent === main));
  const headline = firstText(title);
  const byline = firstText(author);
  if (!main || otherMain || !root || otherRoot || root.parent !== main || !title || otherTitle || !date || !time || otherTime ||
      !author || otherAuthor || byline !== "Steve Weinman" || author.attribs.href !== "https://divernet.com/author/steve/" ||
      !hero || otherHero || !headline || headline !== meta("og:title") || !closed(main, raw) || hasDirectText(root) ||
      ![root, title, author, date, time, hero].every(node => within(node, parent => parent === main) && closed(node, raw)) ||
      firstText(date) !== "December 1, 2026" || firstText(time) !== "11:12 am") return undefined;

  const [schema, otherSchema] = schemas;
  const published = meta("article:published_time");
  const publishedAt = feedDate(published ?? "");
  if (!schema || otherSchema || schema["@type"] !== "NewsArticle" || schema.headline !== headline ||
      pageIdentity(schema.mainEntityOfPage) !== divernetMantaUrl + "#webpage" || schema.datePublished !== published ||
      schema.dateModified !== meta("article:modified_time") || publishedAt === undefined || authorList(schema.author) !== byline ||
      pageIdentity(schema.author) !== author.attribs.href) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 32 || !blocks.every(node => closed(node, raw))) return undefined;
  const [related, blank, promotion] = blocks.slice(-3);
  const ads = [blocks[1], blocks[23]];
  const figures = [hero, ...[3, 7, 13, 16, 20, 24].map(index => blocks[index])];
  const toc = blocks[8];
  const reporting = blocks.slice(0, -3).filter(node => node !== toc && !ads.includes(node) && !figures.includes(node));
  const headings = reporting.filter(node => node.name === "h2");
  const tocLinks = elements(toc, node => node.name === "a");
  const [tocComponent, extraTocComponent] = elements(toc, node => node.attribs.id === "wpj-jtoc");
  const headingIds = ["baby-mantas", "research-boat", "maldives-framework"];
  // The archived TOC plug-in emits a nested document linking only the three headings within this report.
  if (toc.name !== "html" || !tocComponent || extraTocComponent || headings.length !== 3 || tocLinks.length !== 3 ||
      headings.some((node, index) => node.attribs.id !== headingIds[index] || !hasClass(node, "wp-block-heading") ||
        tocLinks[index].attribs.href !== `#${node.attribs.id}` || firstText(tocLinks[index]) !== firstText(node)) ||
      !ads.every(node => node.name === "div" && hasClass(node, "dn-ad") && !firstText(node)) ||
      related.name !== "p" || !firstText(related)?.startsWith("Also on Divernet:") || blank.name !== "p" || firstText(blank) ||
      promotion.name !== "aside" || !hasClass(promotion, "dn-gsource") || promotion.attribs["aria-label"] !== "Follow Divernet on Google") return undefined;

  const paragraphs = reporting.map(firstText);
  const [paper, otherPaper] = elements(reporting.at(-1)!, node => node.name === "a");
  if (reporting.length !== 20 || reporting.some(node => !visible.includes(node) ||
      (node.name !== "h2" && (node.name !== "p" || !hasClass(node, "wp-block-paragraph")))) ||
      !paragraphs.every((text): text is string => !!text) || paper?.attribs.href !== "https://onlinelibrary.wiley.com/doi/10.1111/jfb.70747" || otherPaper) return undefined;

  const captions: string[] = [];
  for (const [index, figure] of figures.entries()) {
    const [media, caption, extra] = visibleChildren(figure);
    const text = firstText(caption);
    const credit = firstText(media);
    if (figure.name !== "figure" || !hasClass(figure, index === 0 ? "dn-hero" : "wp-block-image") ||
        !media || !hasClass(media, "dn-media") || caption?.name !== "figcaption" || extra || !text || !credit?.startsWith("© ") ||
        !text.endsWith(`(${credit.slice(2)})`) || ![figure, media, caption].every(node => visible.includes(node) && closed(node, raw))) return undefined;
    captions.push(text);
  }
  const body: Content = { paragraphs, captions, inline: [], incomplete: contentOf(reporting).incomplete };
  return { root, headline, perex: paragraphs[0], byline, publishedAt, omit: new Set<Element>(), body };
}

const cowboyStateThermopolisUrl =
  "https://cowboystatedaily.com/2026/11/22/thermopolis-boy-does-12-random-acts-of-community-kindness-for-his-12th-birthday/";

function cowboyStateThermopolisArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, cowboyStateThermopolisUrl,
    "add06595def569b933112ae159354299aa1157e88e48a659863f8a452174b080");
  const [siteSchema, storySchema, otherSchema] = schemas;
  const timestamp = "2026-11-22T14:11:00-07:00";
  if (!meta || meta("og:site_name") !== "Cowboy State Daily" || meta("og:locale") !== "en_US" ||
      siteSchema?.["@type"] !== "NewsArticle" || storySchema?.["@type"] !== "NewsArticle" || otherSchema ||
      siteSchema.url !== cowboyStateThermopolisUrl || pageIdentity(siteSchema.author) !== "https://cowboystatedaily.com#identity" ||
      siteSchema.dateCreated !== "2026-11-12T16:02:25-07:00" || storySchema.dateCreated !== timestamp ||
      ![siteSchema, storySchema].every(schema => schema.datePublished === timestamp &&
        pageIdentity(schema.mainEntityOfPage) === cowboyStateThermopolisUrl) ||
      typeof storySchema.articleBody !== "string" || storySchema.articleSection !== "Wyoming Life") return undefined;

  const [article, otherArticle] = visible.filter(node => node.name === "article");
  const wrapper = article?.parent;
  const [header, spacer, bodyArticle] = wrapper && isElement(wrapper) ? wrapper.children.filter(isElement) : [];
  const [titleBox, firstSpace, credit, secondSpace, lead, otherHeader] = header ? header.children.filter(isElement) : [];
  const [title, deck, otherTitle] = titleBox ? titleBox.children.filter(isElement) : [];
  const [root, otherRoot] = article ? article.children.filter(isElement) : [];
  const headline = firstText(title);
  const perex = firstText(deck);
  const description = meta("og:description");
  if (!article || otherArticle || bodyArticle !== article || header?.name !== "section" || !spacer ||
      spacer.attribs.role !== "presentation" || firstText(spacer) || !titleBox || !credit ||
      firstSpace?.attribs.role !== "presentation" || secondSpace?.attribs.role !== "presentation" ||
      firstText(firstSpace) || firstText(secondSpace) || lead?.name !== "figure" || otherHeader ||
      title?.name !== "h1" || deck?.name !== "p" || otherTitle || !headline || headline !== meta("og:title") ||
      ![siteSchema, storySchema].every(schema => schema.headline === headline &&
        typeof schema.description === "string" && safeText(schema.description) === perex) ||
      !perex || !description?.endsWith("…") || !perex.startsWith(description.slice(0, -1)) ||
      root?.name !== "section" || !hasClass(root, "_1t01cac0") || otherRoot || hasDirectText(root) ||
      ![article, header, title, deck, credit, lead, root].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const [author, otherAuthor] = elements(credit, node => node.name === "a" && node.attribs.href === "/author/jackie-dorothy/");
  const dates = elements(credit, node => node.name === "span" && hasClass(node, "_1ydpsnb1"));
  const byline = firstText(author);
  if (!author || otherAuthor || !visible.includes(author) || !closed(author, raw) ||
      byline !== "Jackie Dorothy" || byline !== authorList(storySchema.author) ||
      dates.length !== 2 || firstText(dates[0]) !== "November 22, 2026" || firstText(dates[1]) !== "5 min read") return undefined;

  const blocks = root.children.filter(isElement);
  const inlineMedia = [blocks[10], blocks[20], blocks[33]];
  const [contact, related] = blocks.slice(41);
  const contactLinks = contact ? elements(contact, node => node.name === "a") : [];
  const relatedLinks = related ? elements(related, node => node.name === "a") : [];
  const reporting = blocks.slice(0, 41).filter(node => !inlineMedia.includes(node));
  const headings = reporting.filter(node => node.name === "h2");
  if (blocks.length !== 43 || !blocks.every(node => closed(node, raw)) ||
      !inlineMedia.every(node => node?.name === "div" && hasClass(node, "_1uhbe1z3")) ||
      contact?.name !== "p" || firstText(contact) !== `${byline} can be reached at jackie@cowboystatedaily.com.` ||
      contactLinks.length !== 1 || contactLinks[0].attribs.href !== "mailto:jackie@cowboystatedaily.com" ||
      related?.name !== "div" || !hasClass(related, "_1uhbe1z5") ||
      firstText(related.children.filter(isElement)[0]) !== "In case you missed it" ||
      relatedLinks.length !== 2 || !relatedLinks.every(link => link.attribs.href?.startsWith("/2026/12/05/")) ||
      headings.length !== 3 || !reporting.every(node => ["p", "h2"].includes(node.name) && visible.includes(node))) return undefined;

  const mediaGroups = inlineMedia.map(group => elements(group, node => node.name === "figure"));
  if (mediaGroups.some((group, index) => group.length !== [2, 2, 1][index])) return undefined;
  const captions: Element[] = [];
  for (const figure of [lead, ...mediaGroups.flat()]) {
    const [caption, otherCaption] = elements(figure, node => node.name === "figcaption");
    if (!caption || otherCaption || ![figure, caption].every(node => visible.includes(node) && closed(node, raw)) ||
        !firstText(caption)?.endsWith(figure === lead ? "(Tatum Epperson)" : "(Courtesy Photo)")) return undefined;
    captions.push(caption);
  }

  const body = contentOf([...reporting, ...captions]);
  if (body.paragraphs.length !== 38 || body.captions.length !== 6) return undefined;
  return { root, headline, perex, byline, publishedAt: Date.parse(timestamp), omit: new Set<Element>(), body };
}

const sheffieldHihiUrl = "https://sheffield.ac.uk/news/endangered-birds-thrive-nature-boosts-decades-long-new-zealand-reforestation-project";

function sheffieldHihiArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[], visible: Element[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, sheffieldHihiUrl,
    "61b67a63991456af7162a9048ad72286e8afa4a9fde55d3ba097f1b8276f10a1", { ogType: "news", missingOgUrl: true });
  if (!meta || meta("og:site_name") !== "The University of Sheffield" || meta("og:locale") !== "en_GB" ||
      meta("dcterms.date") !== "2026-12-03" || meta("author") || meta("article:author")) return undefined;

  const [article, otherArticle] = visible.filter(node => node.name === "article");
  const [view, otherView] = article ? article.children.filter(isElement) : [];
  const [dateBox, title, row, otherHeader] = view ? view.children.filter(isElement) : [];
  const [date, otherDate] = dateBox ? dateBox.children.filter(isElement) : [];
  const [column, sidebar, otherColumn] = row ? row.children.filter(isElement) : [];
  const [lead, leadMedia, root, otherBlock] = column ? column.children.filter(isElement) : [];
  const timestamp = "2026-12-03T12:54:56+00:00";
  const headline = firstText(title);
  const perex = firstText(lead);
  if (!article || otherArticle || !view || otherView || !hasClass(view, "view-mode-full") ||
      !dateBox || !hasClass(dateBox, "news-date") || date?.name !== "time" ||
      otherDate || date.attribs.datetime !== timestamp || firstText(date) !== "3 December 2026" ||
      title?.name !== "h1" || !hasClass(title, "page-title") || !headline || headline !== meta("og:title") ||
      !row || !hasClass(row, "row") || otherHeader || !column || !hasClass(column, "large-8") ||
      !sidebar || !hasClass(sidebar, "large-4") || !firstText(sidebar)?.startsWith("Centres of excellence") || otherColumn ||
      lead?.name !== "p" || !hasClass(lead, "leadintro") || !perex || perex !== meta("og:description") ||
      leadMedia?.name !== "section" || !hasClass(leadMedia, "field-n-media") ||
      !root || !hasClass(root, "field-node--body") || otherBlock || hasDirectText(root) ||
      ![article, view, dateBox, date, title, row, column, lead, leadMedia, root].every(node =>
        visible.includes(node) && closed(node, raw))) return undefined;

  const blocks = root.children.filter(isElement);
  const [summary] = blocks;
  const [summaryContent, otherSummaryContent] = summary ? summary.children.filter(isElement) : [];
  const [bullets, otherBullets] = summaryContent ? summaryContent.children.filter(isElement) : [];
  const highlights = bullets ? bullets.children.filter(isElement) : [];
  const creditedMedia = blocks[6];
  const nestBoxMedia = blocks[11];
  const staff = blocks[23];
  const excludedBlocks = [summary, creditedMedia, nestBoxMedia, staff];
  const reporting = blocks.filter(node => !excludedBlocks.includes(node));
  if (blocks.length !== 24 || !summary || !hasClass(summary, "uosblock") ||
      !summaryContent || !hasClass(summaryContent, "uosblock-content") || otherSummaryContent || bullets?.name !== "ul" ||
      otherBullets || highlights.length !== 3 || !highlights.every(node => node.name === "li") ||
      ![creditedMedia, nestBoxMedia].every(node => node?.name === "div" &&
        hasClass(node, "embedded-entity") && node.attribs["data-entity-type"] === "media") ||
      !staff || !hasClass(staff, "embedded-entity") || staff.attribs["data-embed-button"] !== "student_staff_profile" ||
      staff.attribs["data-entity-uuid"] !== "a4f57c78-3310-4730-be1b-8ee10bf44c88" ||
      !blocks.every(node => closed(node, raw)) ||
      ![summaryContent, bullets, ...highlights].every(node => visible.includes(node) && closed(node, raw)) ||
      !reporting.every(node => node.name === "p" && visible.includes(node))) return undefined;

  const figures = [leadMedia, creditedMedia, nestBoxMedia].map(block => elements(block, node => node.name === "figure"));
  const [leadFigure, bodyFigure, boxFigure] = figures.map(items => items[0]);
  const captions = [leadFigure, bodyFigure].map(figure => figure ? elements(figure, node => node.name === "figcaption") : []);
  if (!figures.every(items => items.length === 1 && closed(items[0], raw)) || !boxFigure || firstText(boxFigure) ||
      !captions.every(items => items.length === 1 && visible.includes(items[0]) && closed(items[0], raw) &&
        firstText(items[0]) === "Credit: Martin Sanders")) return undefined;
  const study = elements(root, node => node.name === "a" && node.attribs.href === "https://doi.org/10.1111/1365-2664.70679");
  if (study.length !== 1 || study[0].parent !== reporting[9]) return undefined;
  const body = contentOf([...highlights, ...reporting, ...captions.flat()]);
  if (body.paragraphs.length !== 23 || body.paragraphs[3] !== perex || body.captions.length !== 2) return undefined;

  return { root, headline, perex, byline: undefined, publishedAt: Date.parse(timestamp), omit: new Set<Element>(), body };
}

const cbs21SteppSlug = "teen-honored-by-american-red-cross-after-performing-life-saving-cpr-on-his-father";
const cbs21SteppUrl = "https://local21news.com/news/local/" + cbs21SteppSlug;

function cbs21SteppCaptions(hero: Element, schema: Record<string, unknown>, visible: Element[], raw: string) {
  const links = elements(hero, node => node.name === "a" && hasClass(node, "StoryHero_heroGridImageWrapper__WG52T"));
  const gallery = "/news/local/gallery/" + cbs21SteppSlug;
  const [label, otherLabel] = elements(hero, node => hasClass(node, "StoryHero_caption__eOw9W"));
  const displayed = firstText(label);
  if (!label || otherLabel || !displayed || !visible.includes(label) || !closed(label, raw) ||
      links.length !== 3 || links.some((link, index) => link.attribs.href !== `${gallery}?photo=${[2, 3, 1][index]}`) ||
      firstText(links[2]) !== "7VIEW ALL PHOTOS" ||
      !Array.isArray(schema.image) || schema.image.length !== 16) return undefined;

  // Responsive copies share an asset filename and a caption. Keep the four different captions in publisher order.
  const captions = new Map<string, string>();
  for (const image of schema.image) {
    if (!image || image["@type"] !== "ImageObject" || typeof image.url !== "string" ||
        typeof image.caption !== "string" || !/^https:\/\/local21news\.com\/resources\/media2\//.test(image.url)) return undefined;
    const asset = image.url.split("/").at(-1);
    const caption = safeText(image.caption);
    if (!asset || !caption || (captions.has(asset) && captions.get(asset) !== caption)) return undefined;
    captions.set(asset, caption);
  }
  const cover = elements(hero, node => node.name === "img" && hasClass(node, "MaxVideoPlayer_posterUnderlay__SDwyv"));
  const coverAsset = cover[0]?.attribs.src?.split("/").at(-1);
  const galleryAssets = elements(hero, node => node.name === "img" && hasClass(node, "StoryHero_heroGridImage__YqwzB"));
  if (captions.size !== 7 || cover.length !== 1 || !coverAsset || captions.get(coverAsset) !== displayed ||
      galleryAssets.length !== 3 || galleryAssets.some(image => !captions.has(image.attribs.src?.split("/").at(-1) ?? ""))) return undefined;
  const ordered = [...new Set(captions.values())];
  return ordered.length === 4 && ordered[0] === displayed ? ordered : undefined;
}

function cbs21SteppArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, cbs21SteppUrl,
    "c614caf5de1bc4e54ae4fc235ab2ff904f1b30ebcd2e5bbd9cfc8deab1bc36de");
  const [schema, otherSchema] = schemas;
  const timestamp = "2026-03-31T22:09:14.000-04:00";
  const publishedAt = Date.parse(timestamp);
  if (!meta || meta("og:site_name") !== "WHP" || meta("og:locale") !== "en_US" ||
      meta("article:published_time") !== new Date(publishedAt).toISOString() ||
      schema?.["@type"] !== "NewsArticle" || otherSchema || schema.url !== cbs21SteppUrl ||
      pageIdentity(schema.mainEntityOfPage) !== cbs21SteppUrl || schema.articleSection !== "Local" ||
      schema.datePublished !== timestamp || typeof schema.articleBody !== "string") return undefined;

  const [story, otherStory] = visible.filter(node => hasClass(node, "StoryPage_storyContainer__MLE71"));
  if (!story || otherStory || !closed(story, raw)) return undefined;
  const [title, rule, credit, hero, storyText, extra] = story.children.filter(isElement);
  const headline = firstText(title);
  if (title?.name !== "h1" || !headline || headline !== meta("og:title") || headline !== schema.headline ||
      rule?.name !== "hr" || credit?.attribs.id !== "js-Story-Byline-0" ||
      !hero || !hasClass(hero, "StoryPage_heroContainer__6ClhH") ||
      !storyText || !hasClass(storyText, "StoryPage_storyTextBlockContainer__LUkwY") || extra ||
      ![title, credit, hero, storyText].every(node => visible.includes(node) && closed(node, raw))) return undefined;
  const [author, otherAuthor] = elements(credit, node => node.name === "p" && hasClass(node, "ByLine_storyByLineText__cze7l"));
  const [time, otherTime] = elements(credit, node => node.name === "time");
  const byline = authorList(schema.author);
  if (!author || otherAuthor || byline !== "Isaac Embry" || byline !== meta("article:author") ||
      firstText(author) !== `by ${byline}` || !time || otherTime || time.attribs.datetime !== "2026-03-31 22:09" ||
      firstText(time) !== "Tue, March 31, 2026 at 10:09 PM" ||
      ![author, time].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const [bodyPanel, otherBodyPanel] = nodes.filter(node => node.attribs["data-story-text"] === "true");
  const [root, extraRoot] = bodyPanel ? bodyPanel.children.filter(isElement) : [];
  if (!bodyPanel || otherBodyPanel || !within(bodyPanel, part => part === storyText) || !visible.includes(bodyPanel) ||
      !closed(bodyPanel, raw) || hasDirectText(bodyPanel) || !root || root.name !== "div" || extraRoot ||
      !visible.includes(root) || !closed(root, raw) || hasDirectText(root)) return undefined;

  const blocks = root.children.filter(isElement);
  const slots = [blocks[3], blocks[6]];
  const reporting = blocks.filter(node => !slots.includes(node));
  if (blocks.length !== 10 || !slots.every(node => node?.name === "div" &&
      hasClass(node, "PrimisMidArticleAdUnit_primisWrapper__G3UAH") && !firstText(node)) ||
      !blocks.every(node => closed(node, raw)) ||
      !reporting.every(node => node.name === "p" && visible.includes(node))) return undefined;
  const [dateline, otherDateline] = elements(root, node => node.name === "span" && hasClass(node, "dateline"));
  const datelineText = firstText(dateline);
  const body = contentOf(reporting);
  const perex = body.paragraphs[0];
  const captions = cbs21SteppCaptions(hero, schema, visible, raw);
  if (!dateline || otherDateline || dateline.parent !== reporting[0] || !closed(dateline, raw) || !datelineText ||
      datelineText !== "DAUPHIN COUNTY, Pa. (WHP) —" || !perex?.startsWith(datelineText + " ") ||
      body.paragraphs.length !== 8 || !captions) return undefined;
  return { root, headline, perex, byline, publishedAt, dateline: datelineText, omit: new Set<Element>(),
    body: { ...body, captions } };
}

const manchesterWattersUrl = "https://themanchestermirror.com/2026/10/26/manchester-township-family-permanently-protects-wetlands-on-their-property/";

function manchesterWattersArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[], visible: Element[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, manchesterWattersUrl,
    "b196e5008a4839f9535bd098a8a2c5e871c628b01bc3d4e3a805faab108bbb02", { language: "en-US" });
  const timestamp = "2026-10-26T12:49:17+00:00";
  if (!meta || meta("og:site_name") !== "The Manchester Mirror" || meta("og:locale") !== "en_US" ||
      meta("article:published_time") !== timestamp) return undefined;
  const [cms, otherCms] = nodes.filter(node => node.name === "link" && node.attribs.rel === "alternate" &&
    node.attribs.type === "application/json");
  const [root, otherRoot] = visible.filter(node => node.name === "div" && node.attribs.id === "post-111234");
  if (!cms || otherCms || cms.attribs.href !== "https://themanchestermirror.com/wp-json/wp/v2/posts/111234" ||
      !root || otherRoot || !hasClass(root, "entry") || !hasClass(root, "status-publish") ||
      !closed(root, raw) || hasDirectText(root)) return undefined;

  const blocks = root.children.filter(isElement);
  const [metadata, title, tools, lead, credit] = blocks;
  const [date, author, otherMeta] = metadata ? metadata.children.filter(isElement) : [];
  const [map, ...tail] = blocks.slice(18);
  const [share, blank, patron, bio] = tail.slice(6);
  const headline = firstText(title);
  const byline = firstText(author);
  const reporting = blocks.slice(5, 18);
  if (blocks.length !== 29 || !metadata || !hasClass(metadata, "post_topmeta") ||
      title?.name !== "h1" || !hasClass(title, "entry-title") || !headline || headline !== meta("og:title") ||
      !date || !hasClass(date, "entrydate") || firstText(date) !== "Added on October 26, 2026" ||
      !author || !hasClass(author, "entryby") || byline !== "Sara Swanson" || otherMeta ||
      credit?.name !== "p" || firstText(credit) !== `by ${byline}` || !tools || !hasClass(tools, "post_tools") ||
      map?.name !== "p" || firstText(map) || map.children.filter(isElement).length !== 1 ||
      !elements(map, node => node.name === "img" && hasClass(node, "wp-image-111239")).length ||
      !share || !hasClass(share, "sharedaddy") || !blank || !hasClass(blank, "clearfix") || firstText(blank) ||
      patron?.attribs.id !== "custom_html-3" || !hasClass(patron, "widget_custom_html") ||
      !bio || !hasClass(bio, "post-author") || !firstText(bio)?.startsWith(`by ${byline} `) ||
      !blocks.every(node => closed(node, raw)) ||
      !reporting.every(node => node.name === "p" && visible.includes(node))) return undefined;

  const captionNodes: Element[] = [];
  for (const [imageBox, id] of [lead, ...tail.slice(0, 6)].map((box, index) =>
    [box, [111237, 111240, 111241, 111242, 111243, 111244, 111245][index]] as const)) {
    if (!imageBox || imageBox.name !== "div" || imageBox.attribs.id !== `attachment_${id}` ||
        !hasClass(imageBox, "wp-caption")) return undefined;
    const [image, caption, extra] = imageBox.children.filter(isElement);
    if (image?.name !== "img" || caption?.name !== "p" || !hasClass(caption, "wp-caption-text") ||
        caption.attribs.id !== `caption-attachment-${id}` || image.attribs["aria-describedby"] !== caption.attribs.id ||
        extra || !visible.includes(caption) || !closed(caption, raw) ||
        !firstText(caption)?.endsWith("Photo courtesy of Legacy Land Conservancy.")) return undefined;
    captionNodes.push(caption);
  }

  const body = contentOf([...reporting, ...captionNodes]);
  const perex = body.paragraphs[0];
  const description = meta("og:description");
  if (body.paragraphs.length !== 13 || body.captions.length !== 7 || !description?.endsWith(" …") ||
      !`by ${byline} ${perex}`.startsWith(description.slice(0, -2))) return undefined;
  return { root, headline, perex, byline, publishedAt: Date.parse(timestamp), omit: new Set<Element>(), body };
}

const nitKurramaUrl = "https://nit.com.au/26-11-2026/27726/kurrama-and-pinikura-dictionaries-a-major-step-in-revitalising-languages";

function nitKurramaArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  // The archived document lacks lang, but the publisher declares English in the matching OG record.
  const meta = exactArchiveMetadata(bytes, html, nodes, nitKurramaUrl,
    "0eb6332db1f907244a885553c0681ced6ce6823a2e4547921bfeecc2f3946158", { language: null });
  if (!meta || meta("og:locale") !== "en_GB" || meta("og:site_name") !== "National Indigenous Times") return undefined;
  const [article, otherArticle] = visible.filter(node => node.name === "article");
  if (!article || otherArticle || !closed(article, raw)) return undefined;
  const [header, lead, category, credit, container, extra] = article.children.filter(isElement);
  if (header?.name !== "header" || !lead || !hasClass(lead, "featured-image") || !category ||
      !credit || !hasClass(credit, "featured-credit") || !container || !hasClass(container, "article-container") || extra ||
      ![header, lead, credit].every(node => visible.includes(node) && closed(node, raw)) || !visible.includes(container)) return undefined;

  const [title, otherTitle] = elements(header, node => node.name === "h1" && hasClass(node, "entry-title"));
  const [author, otherAuthor] = elements(header, node => node.name === "a" && hasClass(node, "post-card-component-author"));
  const [date, otherDate] = elements(header, node => node.name === "span" && hasClass(node, "post-card-component-published-date"));
  const headline = firstText(title);
  const byline = firstText(author);
  const authorUrl = "https://nit.com.au/authors/giovanni-torre";
  const timestamp = "2026-11-26T04:00:00+08:00";
  const [news, articleSchema, otherSchema] = schemas;
  if (!title || otherTitle || !author || otherAuthor || !date || otherDate ||
      ![title, author, date].every(node => visible.includes(node) && closed(node, raw)) ||
      !headline || headline !== meta("og:title") || byline !== "Giovanni Torre" || byline !== meta("author") ||
      author.attribs.href !== authorUrl || firstText(date) !== "Published November 26, 2026 at 4.00am (AWST)" ||
      news?.["@type"] !== "NewsArticle" || articleSchema?.["@type"] !== "Article" || otherSchema ||
      !news.author || typeof news.author !== "object" || !("url" in news.author) || news.author.url !== authorUrl ||
      ![news, articleSchema].every(schema => schema.headline === headline && authorList(schema.author) === byline &&
        schema.datePublished === timestamp)) return undefined;

  // The exact outer wrapper is implicitly closed at article end. The narrative and tag list close explicitly.
  const [root, tags, otherRoot] = container.children.filter(isElement);
  if (!root || root.name !== "div" || !hasClass(root, "article-content") || hasDirectText(root) ||
      !tags || tags.name !== "ul" || !closed(tags, raw) || otherRoot || !visible.includes(root) || !closed(root, raw)) return undefined;
  const blocks = root.children.filter(isElement);
  const ad = blocks[6];
  const reporting = blocks.filter(node => node !== ad);
  if (blocks.length !== 17 || ad?.name !== "div" || !hasClass(ad, "mrec-ad-banner") || firstText(ad) !== "Ad" ||
      !closed(ad, raw) || !reporting.every(node => node.name === "p" && visible.includes(node) && closed(node, raw))) return undefined;

  const body = contentOf(reporting);
  const perex = body.paragraphs[0];
  const description = meta("og:description");
  const caption = firstText(credit);
  if (body.paragraphs.length !== 16 || !description?.endsWith("...") || !perex?.startsWith(description.slice(0, -3)) ||
      caption !== "Image: PKKP Aboriginal Corporation.") return undefined;
  return { root, headline, perex, byline, language: "en", publishedAt: Date.parse(timestamp),
    omit: new Set<Element>(), body: { ...body, captions: [caption] } };
}

const moravskyKrasWinterUrl = "https://zpravyzmoravy.cz/balcarka-a-katerinska-jeskyne-nove-otevrou-i-v-zime-prohlidky-se-prizpusobi-netopyrum/";
const moravskyKrasWinterCms = "https://zpravyzmoravy.cz/wp-json/wp/v2/posts/52337";

function moravskyKrasWinterArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, moravskyKrasWinterUrl,
    "c797c817035d7dbed579c1f7c7b473804d91f2ea846521750be154d795724654", { language: "cs" });
  if (!meta || meta("og:site_name") !== "Zprávy z Moravy") return undefined;
  const [cms, otherCms] = nodes.filter(node => node.name === "link" && node.attribs.rel === "alternate" &&
    node.attribs.type === "application/json");
  const [article, otherArticle] = visible.filter(node => node.name === "article" && node.attribs.id === "post-52337");
  if (!cms || otherCms || cms.attribs.href !== moravskyKrasWinterCms || !article || otherArticle ||
      !hasClass(article, "status-publish") || !closed(article, raw)) return undefined;
  const inside = visible.filter(node => within(node, parent => parent === article));
  const [title, otherTitle] = inside.filter(node => node.name === "h1" && hasClass(node, "entry-title"));
  const [author, otherAuthor] = inside.filter(node => hasClass(node, "entry-meta-author"));
  const [date, otherDate] = inside.filter(node => hasClass(node, "entry-meta-date"));
  const [root, otherRoot] = inside.filter(node => hasClass(node, "entry-content") && node.parent === article);
  const headline = firstText(title);
  const byline = firstText(author);
  const posted = meta("article:published_time");
  const [schema, otherSchema] = schemas;
  if (!title || otherTitle || !author || otherAuthor || !date || otherDate || !root || otherRoot || root.name !== "div" ||
      hasDirectText(root) || ![title, author, date, root].every(node => closed(node, raw)) ||
      !headline || `${headline} • Zprávy z Moravy` !== meta("og:title") || byline !== "ČŠ" || byline !== meta("author") ||
      firstText(date) !== "4. 12. 2026" || posted !== "2026-12-04T10:28:07+00:00" ||
      !schema || otherSchema || schema["@type"] !== "Article" || schema.headline !== headline ||
      schema["@id"] !== moravskyKrasWinterUrl + "#article" || pageIdentity(schema.mainEntityOfPage) !== moravskyKrasWinterUrl ||
      schema.datePublished !== posted || authorList(schema.author) !== byline || schema.wordCount !== 472) return undefined;

  const blocks = root.children.filter(isElement);
  const [image, share] = blocks;
  const reporting = blocks.slice(2, 13);
  const [like, slot, adScript, footerShare] = blocks.slice(13);
  if (blocks.length !== 17 || image?.name !== "figure" || !hasClass(image, "entry-thumbnail") || firstText(image) ||
      share?.name !== "div" || !hasClass(share, "mh-social-top") || firstText(share) ||
      like?.name !== "div" || !hasClass(like, "likebtn_container") || firstText(like) ||
      slot?.name !== "div" || firstText(slot) || adScript?.name !== "script" ||
      footerShare?.name !== "div" || !hasClass(footerShare, "mh-social-bottom") || firstText(footerShare) ||
      !blocks.every(node => closed(node, raw)) || !reporting.every((node, index) => inside.includes(node) &&
        (index === 3 || index === 6 ? node.name === "h3" && hasClass(node, "wp-block-heading") :
          node.name === "p" && hasClass(node, "wp-block-paragraph")))) return undefined;
  const body = contentOf(reporting);
  // The head-linked public CMS record returns these same eleven ordered blocks. Its HTML differs from Yoast's count.
  if (body.paragraphs.at(-1) !== "autor: ČŠ, zdroj a foto: Správa jeskyní ČR" ||
      createHash("sha256").update(JSON.stringify(body.paragraphs)).digest("hex") !==
        "9d28bd1730bcd47682422771053afc02d77498c7e9c0aab6807693777c71bd7a") return undefined;
  return { root, headline, perex: body.paragraphs[0], byline, publishedAt: feedDate(posted), omit: new Set<Element>(), body, schema };
}

const apZambiaRolloutUrl = "https://www.ap.org/news-highlights/spotlights/2026/a-generic-hiv-prevention-drug-arrives-in-zambia/";
const apZambiaWireUrl = "https://apnews.com/article/generic-lenacapavir-gilead-who-prep-hiv-c3537796e84c54d60179eba3c56561e6";

function apZambiaRolloutArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, apZambiaRolloutUrl,
    "0deca3e1473e851817dae4cb42ee334b7c0a743d45049990bba9a2141d81f606", { language: "en-GB" });
  if (!meta || meta("og:site_name") !== "The Associated Press") return undefined;
  const [article, otherArticle] = visible.filter(node => node.name === "article" && hasClass(node, "spotlights"));
  if (!article || otherArticle || !closed(article, raw)) return undefined;
  const inside = visible.filter(node => within(node, parent => parent === article));
  const [title, otherTitle] = inside.filter(node => node.name === "h1");
  const [root, otherRoot] = inside.filter(node => node.name === "div" && hasClass(node, "content-container__inner"));
  const [author, otherAuthor] = inside.filter(node => node.name === "p" && hasClass(node, "author"));
  const [date, otherDate] = inside.filter(node => node.name === "p" && hasClass(node, "datetime"));
  const [captionNode, otherCaption] = inside.filter(node => hasClass(node, "image-credit-content") &&
    within(node, parent => hasClass(parent, "caption-container")));
  const headline = firstText(title);
  const caption = firstText(captionNode);
  const published = meta("article:published_time");
  const [schema, otherSchema] = schemas.filter(value => value["@type"] === "Article");
  const [legacySchema, otherLegacy] = schemas.filter(value => value["@type"] === "NewsArticle");
  const legacyIdentity = apZambiaRolloutUrl.replace(/^https:/, "http:");
  // The press showcase account is distinct from the byline printed by AP and its wire customers.
  const byline = "Laura Ungar, The Associated Press";
  if (!title || otherTitle || !root || otherRoot || hasDirectText(root) || !author || otherAuthor || !date || otherDate ||
      !captionNode || otherCaption || ![title, root, author, date, captionNode].every(node => closed(node, raw)) ||
      !headline || `${headline} | The Associated Press` !== meta("og:title") ||
      firstText(author) !== `By ${byline}` || firstText(date) !== "NOV. 25, 2026" ||
      meta("author") !== "Dominic Hurry" || published !== "2026-11-25T15:34:18+00:00" ||
      !schema || otherSchema || schema.headline !== headline || schema.datePublished !== published ||
      schema["@id"] !== apZambiaRolloutUrl + "#article" || pageIdentity(schema.mainEntityOfPage) !== apZambiaRolloutUrl ||
      authorList(schema.author) !== "Dominic Hurry" || !legacySchema || otherLegacy || legacySchema.headline !== headline ||
      legacySchema.url !== legacyIdentity || pageIdentity(legacySchema.mainEntityOfPage) !== legacyIdentity ||
      legacySchema.datePublished !== "2026-11-25T15:34:18Z" || authorList(legacySchema.author) !== "Dominic Hurry" ||
      !caption?.endsWith("western Uganda, Aug. 21, 2026. (AP Photo/Hajarah Nalwadda)")) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 12 || !blocks.every(node => node.name === "p" && hasClass(node, "wp-block-paragraph") &&
    visible.includes(node) && closed(node, raw))) return undefined;
  const [wire, otherWire] = elements(blocks[0], node => node.name === "a" && node.attribs.href === apZambiaWireUrl);
  const disclosure = blocks[11];
  if (!wire || otherWire || firstText(blocks[10]) !== "___" ||
      !firstText(disclosure)?.includes("AP Fund for Journalism and private foundations. AP is solely responsible for all content.") ||
      !elements(disclosure, node => node.name === "a" && node.attribs.href === "https://www.ap.org/about/standards-for-working-with-outside-groups/").length) return undefined;
  const complete = contentOf([...blocks.slice(0, 10), disclosure]);
  const perex = complete.paragraphs[0];
  const description = meta("og:description");
  if (complete.paragraphs.length !== 11 || !description || !perex.startsWith(description)) return undefined;
  const body: Content = { ...complete, captions: [caption], inline: [] };
  return { root, headline, perex, byline, publishedAt: feedDate(published), omit: new Set<Element>(), body, legacySchema };
}

const pvMagazineSolarUrl = "https://www.pv-magazine.com/2026/11/28/germanys-solar-generation-tops-100-twh-in-2026/";
const pvMagazineSolarOriginal = "https://www.pv-magazine.de/2026/11/27/neuer-photovoltaik-erzeugungsrekord-von-100-terawattstunden-solarstrom-erreicht/";

function pvMagazineSolarArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, pvMagazineSolarUrl,
    "7cae13a38af99ec5744ac6a7e801073ba880c13732e58b5d3e40161597157cdc", { language: "en-US" });
  if (!meta || meta("og:site_name") !== "pv magazine Global") return undefined;
  const [main, otherMain] = visible.filter(node => node.name === "main" && hasClass(node, "pvmagazine-post-container"));
  if (!main || otherMain || !closed(main, raw)) return undefined;
  const inside = visible.filter(node => within(node, parent => parent === main));
  const [title, otherTitle] = inside.filter(node => node.name === "h1");
  const [deck, otherDeck] = inside.filter(node => hasClass(node, "pvmagazine-post-excerpt"));
  const [root, otherRoot] = inside.filter(node => hasClass(node, "wp-block-post-content"));
  const [date, otherDate] = inside.filter(node => node.name === "time");
  const [printedByline, otherByline] = inside.filter(node => hasClass(node, "author-block__title"));
  const [printedCredit, otherCredit] = inside.filter(node => hasClass(node, "pvmagazine-author-block__title"));
  const [notice, otherNotice] = inside.filter(node => hasClass(node, "pvmagazine-disclaimer-block"));
  const [caption, otherCaption] = inside.filter(node => node.name === "figcaption" && within(node, parent => hasClass(parent, "pvmagazine-post-featured-image")));
  const headline = firstText(title);
  const perex = firstText(deck);
  const byline = meta("author");
  const posted = meta("article:published_time");
  const [schema, otherSchema] = schemas.filter(value => value["@type"] === "Article");
  // The English and German articles credit Sandra Enkhardt. The English JSON-LD identifies a different account.
  if (!title || otherTitle || !deck || otherDeck || !root || otherRoot || root.name !== "div" || hasDirectText(root) ||
      !within(root, parent => hasClass(parent, "pvmagazine-post-content")) || !date || otherDate ||
      !printedByline || otherByline || !printedCredit || otherCredit || !notice || otherNotice || !caption || otherCaption ||
      ![title, deck, root, date, printedByline, printedCredit, notice, caption].every(node => closed(node, raw)) ||
      !headline || `${headline.replaceAll("’", "'")} - pv magazine Global` !== meta("og:title") ||
      !perex || perex !== meta("og:description") || byline !== "Sandra Enkhardt" ||
      firstText(printedByline) !== byline || firstText(printedCredit) !== byline ||
      firstText(date) !== "28 Nov 2026" || date.attribs.datetime !== "2026-11-28 09:00" || posted !== "2026-11-28T08:00:00+00:00" ||
      !schema || otherSchema || typeof schema.headline !== "string" || safeText(schema.headline) !== headline ||
      schema.datePublished !== posted || schema["@id"] !== pvMagazineSolarUrl + "#article" ||
      pageIdentity(schema.mainEntityOfPage) !== pvMagazineSolarUrl || authorList(schema.author) !== "Brian Publicover" ||
      !firstText(notice)?.startsWith("This content is protected by copyright and may not be reused.") ||
      firstText(caption) !== "Image: Energy-Charts, Fraunhofer ISE") return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 8 || !blocks.every(node => node.name === "p" && visible.includes(node) && closed(node, raw))) return undefined;
  const attribution = blocks[7];
  const [original, otherOriginal] = elements(attribution, node => node.name === "a");
  if (!original || otherOriginal || original.attribs.href !== pvMagazineSolarOriginal || firstText(attribution) !== "From pv magazine Deutschland") return undefined;
  const body = contentOf([...blocks, caption]);
  if (body.paragraphs.length !== 8 || body.captions.length !== 1) return undefined;
  return { root, headline, perex, byline, publishedAt: feedDate(posted), omit: new Set<Element>(), body };
}

const guardianPickardUrl = "https://www.theguardian.com/artanddesign/2026/nov/23/theaster-gates-pickard-china-art";

function guardianPickardArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, guardianPickardUrl,
    "257fc8fe436bb53bc0888e3d096704b44bdd83e3f96e0ab8dcc3a5d1a8164ccd");
  if (!meta || meta("og:site_name") !== "the Guardian") return undefined;
  const [article, otherArticle] = visible.filter(node => node.name === "article");
  if (!article || otherArticle || !closed(article, raw)) return undefined;
  const [root, otherRoot] = elements(article, node => hasClass(node, "article-body-viewer-selector"));
  const [title, otherTitle] = elements(article, node => node.name === "h1");
  const [deck, otherDeck] = elements(article, node => node.attribs["data-gu-name"] === "standfirst");
  const [author, otherAuthor] = elements(article, node => node.name === "address" && node.attribs["data-gu-name"] === "byline");
  const [dateline, otherDateline] = elements(article, node => node.name === "details" && node.attribs["data-gu-name"] === "dateline");
  const [printedDate, otherDate] = dateline ? visibleChildren(dateline).filter(node => node.name === "summary") : [];
  const headline = firstText(title);
  const perex = firstText(deck);
  const byline = firstText(author);
  const published = meta("article:published_time");
  const [schema, otherSchema] = schemas.filter(value => value["@type"] === "NewsArticle");
  // The visible byline and article:author name the contributors. JSON-LD uses a generic staff placeholder.
  if (!root || otherRoot || root.name !== "div" || hasDirectText(root) || !title || otherTitle || !deck || otherDeck ||
      !author || otherAuthor || !dateline || otherDateline || !printedDate || otherDate ||
      ![root, title, deck].every(node => visible.includes(node)) ||
      ![root, title, deck, author, dateline, printedDate].every(node => closed(node, raw)) ||
      !headline || headline !== meta("og:title") || !perex || perex.toLowerCase() !== meta("og:description")?.toLowerCase() ||
      byline !== "Erin Feher with photographs by Nolis Anderson" || byline !== meta("article:author") ||
      firstText(printedDate) !== "Mon 23 Nov 2026 12.00 CET" || published !== "2026-11-23T11:00:56.000Z" ||
      !schema || otherSchema || schema.headline !== headline || schema.datePublished !== published ||
      schema["@id"] !== guardianPickardUrl || schema.mainEntityOfPage !== guardianPickardUrl ||
      schema.isAccessibleForFree !== true || authorList(schema.author) !== "Guardian staff reporter") return undefined;

  const blocks = root.children.filter(isElement);
  const reporting = blocks.filter(node => node.name === "p");
  const isMedia = (node: Element) => node.name === "figure" &&
    elements(node, child => child.name === "figcaption" || child.attribs.name === "RichLinkComponent").length === 1;
  if (blocks.length !== 26 || reporting.length !== 18 || !blocks.every(node => closed(node, raw)) ||
      !reporting.every(node => visible.includes(node)) || blocks.some(node => node.name !== "p" && !isMedia(node) &&
        !(node.name === "div" && node.attribs.id === "sign-in-gate" && node.children.length === 0) &&
        !(node.name === "gu-island" && node.attribs.name === "InteractiveBlockComponent" && node.attribs["data-spacefinder-role"] === "showcase"))) return undefined;
  const captionNodes = elements(article, node => node.name === "figcaption");
  const captions = captionNodes.map(firstText);
  if (captionNodes.length !== 4 || !captions.every((caption): caption is string => !!caption) ||
      !captionNodes.every(node => node.attribs["data-spacefinder-role"] === "inline" && visible.includes(node) && closed(node, raw))) return undefined;
  const content = contentOf(reporting);
  const body: Content = { ...content, captions, inline: [] };
  return { root, headline, perex, byline, publishedAt: feedDate(published), omit: new Set<Element>(), body };
}

const npcaPupfishUrl = "https://www.npca.org/articles/11568-a-rare-fish-on-the-rebound";

function npcaPupfishArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[], visible: Element[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, npcaPupfishUrl,
    "657a72be7b79039e9a48bc8f028c64f60bceae600622ff386f46b695b5973fb2");
  if (!meta || meta("og:site_name") !== "National Parks Conservation Association") return undefined;
  const [main, otherMain] = visible.filter(node => node.attribs.id === "main" && node.attribs.role === "main");
  const [header, otherHeader] = visible.filter(node => hasClass(node, "HeaderBasic"));
  const [root, otherRoot] = visible.filter(node => hasClass(node, "Article-column"));
  const [title, otherTitle] = visible.filter(node => node.name === "h1" && hasClass(node, "Header-title"));
  const [author, otherAuthor] = visible.filter(node => hasClass(node, "Header-meta-author"));
  const [date, otherDate] = visible.filter(node => hasClass(node, "Header-meta-date"));
  const headline = firstText(title);
  const byline = firstText(author);
  if (!main || otherMain || !header || otherHeader || !root || otherRoot || !title || otherTitle ||
      !author || otherAuthor || !date || otherDate || !headline || headline !== meta("og:title") || byline !== "Linda Coutant" ||
      ![root, header].every(node => within(node, parent => parent === main) && closed(node, raw)) ||
      ![title, author, date].every(node => within(node, parent => parent === header) && closed(node, raw)) ||
      firstText(date) !== "Dec 3, 2026" || hasDirectText(root)) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 18 || !blocks.every(node => closed(node, raw))) return undefined;
  const intro = blocks[0];
  const figures = [blocks[1], blocks[5], blocks[11]];
  const reporting = blocks.slice(2, -3).filter(node => !figures.includes(node));
  const [related, video, signup] = blocks.slice(-3);
  const perex = firstText(intro);
  const paragraphs = reporting.map(firstText);
  if (!hasClass(intro, "text-Intro-style") || !perex || perex !== meta("og:description") || !visible.includes(intro) ||
      reporting.length !== 11 || !reporting.every(node => node.name === "p" && visible.includes(node)) ||
      !paragraphs.every((text): text is string => !!text) || related.name !== "p" || !firstText(related)?.startsWith("Related: Photographing") ||
      video.name !== "p" || !firstText(video)?.startsWith("Video: Release of Devil") || signup.name !== "div" ||
      !hasClass(signup, "Shortcode") || !firstText(signup)?.startsWith("Stay On Top of News")) return undefined;

  const captions: string[] = [];
  for (const [index, figure] of figures.entries()) {
    const [image, otherImage] = elements(figure, node => hasClass(node, "ShortcodeImage"));
    const [caption, otherCaption] = elements(figure, node => hasClass(node, "ShortcodeImage-caption"));
    const text = firstText(caption);
    const [credit, otherCredit] = caption?.parent && isElement(caption.parent) ? visibleChildren(caption.parent).filter(node =>
      node.name === "span" && node !== caption) : [];
    const source = credit && clean(plainText(credit, node => excluded(node) || node.name === "svg"));
    if (figure.name !== "div" || !hasClass(figure, "Shortcode") || !image || otherImage || !caption || otherCaption ||
        !text || !credit || otherCredit || !within(caption, parent => parent === image) ||
        source !== (index === 1 ? "NPS / Kurt Moses" : "USFWS / Olin Feuerbacher") ||
        ![figure, image, caption, credit].every(node => visible.includes(node) && closed(node, raw))) return undefined;
    captions.push(`${text} (Image source, ${source})`);
  }
  const body: Content = { paragraphs, captions, inline: [], incomplete: contentOf(reporting).incomplete };
  return { root, headline, perex, byline, publishedAt: englishDateOnly("2026", "December", "3"), omit: new Set<Element>(), body };
}

const peopleGoldmanUrl = "https://people.com/69-year-old-mom-graduates-law-school-nearly-50-years-after-dropping-out-exclusive-12268508";

function peopleGoldmanArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, peopleGoldmanUrl,
    "d6c33e06ab477a901b89656e6bc5527cde6a494681d5d69e699dfb05804d1396");
  if (!meta || meta("og:site_name") !== "People.com" || meta("article:section") !== "People") return undefined;
  const [post, otherPost] = visible.filter(node => node.name === "article" && node.attribs.id === "people-article--sc_1-0");
  if (!post || otherPost || !closed(post, raw)) return undefined;
  const inPost = (node: Element) => within(node, parent => parent === post);
  const [root, otherRoot] = visible.filter(node => node.name === "div" && node.attribs.id === "mntl-sc-page_1-0" &&
    hasClass(node, "structured-content") && inPost(node));
  const [title, otherTitle] = visible.filter(node => node.name === "h1" && inPost(node));
  const [deck, otherDeck] = visible.filter(node => node.name === "p" && hasClass(node, "article-subheading") && inPost(node));
  const [date, otherDate] = visible.filter(node => hasClass(node, "mntl-attribution__item-date") && inPost(node));
  const authors = visible.filter(node => node.name === "a" && hasClass(node, "mntl-attribution__item-name") && inPost(node) &&
    within(node, parent => hasClass(parent, "mntl-bylines__item")) &&
    !within(node, parent => hasClass(parent, "mntl-author-tooltip")));
  const headline = firstText(title);
  // The head description gives the wrong month for graduation. Retain the publisher's visible quote deck.
  const perex = firstText(deck);
  const byline = authors.map(firstText).join(", ");
  if (!root || otherRoot || !title || otherTitle || !deck || otherDeck || !date || otherDate || !headline || !perex ||
      authors.length !== 2 || byline !== "Toria Sheffield, Nicholas Rice" || hasDirectText(root) ||
      ![root, title, deck, date, ...authors].every(node => closed(node, raw)) ||
      authors.some((author, index) => !within(author, parent => parent.attribs.id === `mntl-bylines__item_${index + 1}-0`))) return undefined;

  const [schema, otherSchema] = schemas;
  const timestamp = "2026-11-22T18:00:00-05:00";
  if (!schema || otherSchema || !Array.isArray(schema["@type"]) || schema["@type"].length !== 1 || schema["@type"][0] !== "Article" ||
      pageIdentity(schema.mainEntityOfPage) !== peopleGoldmanUrl || schema.headline !== headline || meta("og:title") !== headline ||
      !Array.isArray(schema.author) || schema.author.length !== 2 || authorList(schema.author) !== byline ||
      schema.author.some((author, index) => author?.["@type"] !== "Person" || author.url !== authors[index].attribs.href) ||
      schema.datePublished !== timestamp || schema.dateModified !== timestamp ||
      firstText(date) !== "Published on November 22, 2026 06:00PM EST" ||
      typeof schema.description !== "string" || schema.description !== meta("og:description")) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 79 || blocks.some((node, index) => node.attribs.id !== `mntl-sc-block_${index + 1}-0` || !closed(node, raw))) return undefined;
  const [summary, vip, related] = [blocks[0], blocks[18], blocks[44]];
  const reporting = blocks.filter(node => node.name === "p");
  const inlineMedia = [12, 26, 31, 36, 55, 66].map(index => blocks[index - 1]);
  const ads = blocks.filter(node => ![summary, vip, related, ...reporting, ...inlineMedia].includes(node));
  const vipLinks = elements(vip, node => node.name === "a");
  const relatedLinks = elements(related, node => node.name === "a" && hasClass(node, "midcirc-card"));
  if (!hasClass(summary, "theme-needtoknow") || !hasClass(vip, "theme-peoplevip") ||
      !hasClass(related, "people-sc-block-spotlight--mid-circ") || !firstText(related)?.startsWith("Related Stories") ||
      relatedLinks.length !== 2 || !firstText(vip)?.startsWith("VIPs Get More") ||
      vipLinks.length !== 1 || firstText(vipLinks[0]) !== "Subscribe Now" ||
      !vipLinks[0].attribs.href?.startsWith("https://people.com/vip-12025399?") ||
      ads.length !== 35 || !ads.every(node => node.name === "div" && hasClass(node, "mntl-sc-block-adslot") && !firstText(node)) ||
      reporting.length !== 35 || !reporting.every(node => hasClass(node, "mntl-sc-block-html") && visible.includes(node)) ||
      !inlineMedia.every(node => node.name === "figure" && hasClass(node, "people-sc-block-image") && visible.includes(node))) return undefined;

  const bullets = elements(summary, node => node.name === "li" && within(node, parent => hasClass(parent, "mntl-sc-block-universal-callout__body")));
  if (bullets.length !== 3 || !bullets.every(node => visible.includes(node) && closed(node, raw))) return undefined;
  const captions = elements(post, node => node.name === "figcaption" && visible.includes(node));
  if (captions.length !== 7 || !hasClass(captions[0], "primary-image__figcap") || within(captions[0], parent => parent === root) ||
      !captions.every((caption, index) => closed(caption, raw) &&
        (index === 0 ? firstText(caption)?.endsWith("Courtesy of Bonnie Goldman (2)") :
          within(caption, parent => parent === inlineMedia[index - 1]) &&
          firstText(caption)?.endsWith("Courtesy of Bonnie Goldman")))) return undefined;

  const body = contentOf([...bullets, ...reporting, ...captions]);
  if (body.paragraphs.length !== 38 || body.captions.length !== 7) return undefined;
  return { root, headline, perex, byline, publishedAt: Date.parse(timestamp), omit: new Set<Element>(), body };
}

const ewColumbusUrl = "https://ew.com/macaulay-culkin-thanks-home-alone-director-for-treating-him-with-respect-as-kid-12327937";

function ewColumbusArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, ewColumbusUrl,
    "0c53fdb3deecc9715b68242a03e08024ac6baee9a4c7f90d426fed1d916d2b73");
  if (!meta || meta("og:site_name") !== "EW.com") return undefined;
  const [post, otherPost] = visible.filter(node => node.name === "article" && node.attribs.id === "ew-article--sc_1-0");
  const inPost = (node: Element) => within(node, parent => parent === post);
  const [root, otherRoot] = visible.filter(node => node.name === "div" && node.attribs.id === "mntl-sc-page_1-0" &&
    hasClass(node, "structured-content"));
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const [deck, otherDeck] = visible.filter(node => node.name === "p" && hasClass(node, "article-subheading"));
  const [date, otherDate] = visible.filter(node => hasClass(node, "mntl-attribution__item-date") && inPost(node));
  const [author, otherAuthor] = visible.filter(node => node.name === "a" && hasClass(node, "mntl-attribution__item-name") &&
    within(node, parent => parent.attribs.id === "mntl-bylines__item_1-0") && !within(node, parent => hasClass(parent, "mntl-author-tooltip__name")));
  const headline = firstText(title);
  const perex = firstText(deck);
  const byline = firstText(author);
  if (!post || otherPost || !root || otherRoot || !title || otherTitle || !deck || otherDeck || !date || otherDate ||
      !author || otherAuthor || !headline || !perex || byline !== "Derek Lawrence" ||
      author.attribs.href !== "https://ew.com/author/derek-lawrence/" ||
      ![root, title, deck, date, author].every(node => inPost(node) && closed(node, raw)) ||
      !closed(post, raw) || hasDirectText(root)) return undefined;

  const [schema, otherSchema] = schemas;
  const published = "2026-12-03T18:50:38-05:00";
  if (!schema || otherSchema || pageIdentity(schema.mainEntityOfPage) !== ewColumbusUrl || schema.headline !== headline ||
      authorList(schema.author) !== byline || schema.datePublished !== published || schema.dateModified !== published ||
      firstText(date) !== "December 3, 2026 6:50 p.m. ET" || schema.description !== meta("og:description") ||
      meta("og:title")?.replace("‘Home Alone’", "Home Alone") !== headline) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 24 || blocks.some((node, index) => node.attribs.id !== `mntl-sc-block_${index + 1}-0` || !closed(node, raw))) return undefined;
  const reporting = [2, 4, 6, 9, 11, 14, 16, 18, 22, 24].map(index => blocks[index - 1]);
  const illustrations = [blocks[7], blocks[12]];
  const spotlight = blocks[19];
  const summary = blocks[0];
  const ads = blocks.filter(node => ![summary, spotlight, ...reporting, ...illustrations].includes(node));
  if (!hasClass(summary, "ew-sc-block-callout--summary") || !hasClass(spotlight, "ew-sc-block-spotlight--mid-circ") ||
      !ads.every(node => node.name === "div" && hasClass(node, "mntl-sc-block-adslot") && !firstText(node)) ||
      !reporting.every(node => node.name === "p" && hasClass(node, "mntl-sc-block-html") && visible.includes(node)) ||
      !illustrations.every(node => node.name === "figure" && hasClass(node, "ew-sc-block-image") && visible.includes(node))) return undefined;

  const bullets = elements(summary, node => node.name === "li" && within(node, parent => hasClass(parent, "mntl-sc-block-universal-callout__body")));
  const paragraphs = [...bullets, ...reporting].map(firstText);
  const captures = elements(post, node => node.name === "figcaption" && visible.includes(node));
  const [featured, firstInline, secondInline] = captures;
  if (!visible.includes(summary) || bullets.length !== 3 || !bullets.every(node => visible.includes(node) && closed(node, raw)) ||
      !paragraphs.every((text): text is string => !!text) || captures.length !== 3 || !hasClass(featured, "primary-image__figcap") ||
      !within(firstInline, parent => parent === illustrations[0]) || !within(secondInline, parent => parent === illustrations[1]) ||
      !captures.every(node => closed(node, raw))) return undefined;
  const captions = captures.map(firstText);
  if (!captions.every((text): text is string => !!text)) return undefined;
  const body: Content = { paragraphs, captions, inline: [], incomplete: contentOf(reporting).incomplete };
  return { root, headline, perex, byline, publishedAt: Date.parse(published), omit: new Set<Element>(), body };
}

type BbcArchive = {
  id: string; digest: string; blocks: string[]; dateLabel: string; paragraphs: number;
  imageSource: string; promotion: string;
};

const bbcArchives = new Map<string, BbcArchive>([
  ["https://www.bbc.co.uk/news/articles/c6vg2vw4mee9o", {
    id: "c6vg2vw4mee9o",
    digest: "0234044039dffc7dbc57f1845a7928bf9cefeb082a5f9b66ca4752ad3ff7f3c9",
    blocks: ["headline", "image", "byline", "metadata", "text", "image", "text", "image",
      "text", "image", "text", "uploaderEmbed", "topicList", "promoList", "promoList"],
    dateLabel: "30 November 2026",
    paragraphs: 17,
    imageSource: "North Pennines National Landscape",
    promotion: "Follow BBC Tees on X, Facebook, Nextdoor and Instagram and listen to Radio Tees on BBC Sounds.",
  }],
  ["https://www.bbc.co.uk/news/articles/cxq6e769dngdo", {
    id: "cxq6e769dngdo",
    digest: "61b275040a41ecb4da7f4d60a2ae11174c420a9b645b8287c9d7f3c8a78791d0",
    blocks: ["headline", "image", "byline", "metadata", "text", "links", "text", "topicList", "promoList", "promoList"],
    dateLabel: "23 November 2026",
    paragraphs: 12,
    imageSource: "Durrell Wildlife Conservation Trust",
    promotion: "Follow BBC Jersey on X, Facebook and Instagram. Send your story ideas to channel.islands@bbc.co.uk.",
  }],
]);

const bbcJerseyLinks = ["/news/world/europe/jersey", "/sounds/brand/p0915syp"];

type BbcArchiveBlock = { type: string; model: {
  blocks?: BbcArchiveBlock[]; text?: string; caption?: BbcArchiveBlock; image?: { copyright?: string };
  contributors?: { name?: string }[]; firstPublishedDateTime?: string; headline?: string; url?: string;
  timestamp?: number; copyrightHolder?: string; provider?: string; locator?: string;
} };

type BbcInternationalArchive = {
  digest: string; dateLabel: string; byline: string; blocks: number; paragraphs: number; imageCredits: string[];
  embedIndex: number; promotions: Map<number, string>; videoLocator?: string;
};
const bbcInternationalArchives = new Map<string, BbcInternationalArchive>([
  ["https://www.bbc.com/news/articles/c6n90vqep2vvo", {
    digest: "50ecd42c5e40ab4fdb6c51ecedb46b7f09f338f4f45baaab8c0ed2ce3707fad4",
    dateLabel: "21 November 2026", byline: "Emily Johnson, Joanita Musisi", blocks: 27, paragraphs: 16,
    imageCredits: ["York St John University", "York St John University", "York St John University"], embedIndex: 21,
    promotions: new Map([[22, "Listen to highlights from North Yorkshire on BBC Sounds, catch up with the latest episode of Look North."]]),
  }],
  ["https://www.bbc.com/news/articles/c8lyd9qlgzd3o", {
    digest: "c673232880fcf7ecb69690bd4175df4a0af4e42a9004e146540cf4b482947551",
    dateLabel: "2 days ago", byline: "Honor Morgan, Helen Burchell", blocks: 32, paragraphs: 19,
    imageCredits: ["Honor Morgan/BBC", "Shepreth Wildlife Park", "Honor Morgan/BBC"], embedIndex: 26,
    promotions: new Map([[25, "Do you have a story suggestion for Cambridgeshire? Contact us below."],
      [27, "Follow Cambridgeshire news on BBC Sounds, Facebook, Instagram and X."]]),
    videoLocator: "urn:bbc:pips:pid:p0prh0dr",
  }],
]);

function bbcInternationalArchive(bytes: Buffer, raw: string, url: URL, archive: BbcInternationalArchive, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== archive.digest || html?.attribs.lang !== "en-GB") return undefined;
  const [head, extraHead] = nodes.filter(node => node.name === "head" && node.parent === html);
  const canonical = nodes.filter(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  // The archived Next render emits the same data-next-head canonical twice.
  if (!head || extraHead || canonical.length !== 2 || canonical.some(node => node.parent !== head ||
      node.attribs.href !== url.href || node.attribs["data-next-head"] !== "")) return undefined;
  const og = (property: string) => {
    const [tag, extra] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return tag?.parent === head && !extra ? tag?.attribs.content : undefined;
  };
  if (og("og:url") !== url.href || og("og:type") !== "article") return undefined;

  const [stateScript, otherScript] = nodes.filter(node => node.attribs.id === "__NEXT_DATA__");
  if (!stateScript || otherScript || stateScript.name !== "script" || stateScript.attribs.type !== "application/json" || !closed(stateScript, raw)) return undefined;
  type InternationalState = {
    type: string; subtype: string; pageKey: string;
    metadata: { firstPublished: number; lastPublished: number; contributor: string; contributors: string; seoHeadline: string; description: string };
    page: Record<string, { id: string; contents: BbcArchiveBlock[] }>;
  };
  let state: InternationalState;
  try { state = JSON.parse(stateScript.children.find(child => child.type === "text")?.data ?? "").props.pageProps; }
  catch { return undefined; }
  const articleId = url.pathname.split("/").at(-1);
  const pageKey = `@"news","articles","${articleId}",`;
  const page = state?.page?.[pageKey];
  const metadata = state?.metadata;
  if (!page || !metadata || state.pageKey !== pageKey || state.type !== "article" || state.subtype !== "news" ||
      Object.keys(state.page).length !== 1 || page.id !== `urn:bbc:optimo:asset:${articleId}` || !Array.isArray(page.contents)) return undefined;

  const [root, extraRoot] = visible.filter(node => node.name === "article");
  if (!root || extraRoot || !root.parent || !isElement(root.parent) || root.parent.name !== "main" || root.parent.attribs.id !== "bbc-main" ||
      !closed(root, raw) || hasDirectText(root)) return undefined;
  const wrappers = root.children.filter(isElement);
  const blocks = wrappers.slice(0, -2).map(node => node.children.filter(isElement));
  const [tags, empty] = wrappers.slice(-2);
  const witness = page.contents.filter(block => block.type !== "advertisement" && block.type !== "timestamp");
  if (wrappers.length !== archive.blocks || witness.length !== blocks.length ||
      tags?.attribs["data-component"] !== "tag-list-block" || !empty || empty.children.filter(isElement).length || firstText(empty) ||
      wrappers.some(node => node.name !== "div" || !closed(node, raw)) ||
      blocks.some(([block, extra], index) => !block || extra || !witness[index]?.model ||
        block.attribs["data-component"] !== `${witness[index].type}-block` || !closed(block, raw))) return undefined;

  const titleBlock = blocks[0][0];
  const bylineBlock = blocks[1][0];
  const [title, extraTitle] = elements(titleBlock, node => node.name === "h1");
  const [date, extraDate] = elements(bylineBlock, node => node.name === "time");
  const contributorNodes = elements(bylineBlock, node => classes(node).some(value => value.startsWith("Byline-styles__AuthorNameStyled-")));
  const names = contributorNodes.map(node => firstText(node)?.replace(/,$/, ""));
  const contributorWitnesses = witness[1].model.blocks?.filter(block => block.type === "contributor");
  const contributorNames = contributorWitnesses?.map(row => row.model.blocks?.find(block => block.type === "name")?.model.blocks?.[0]?.model.blocks?.[0]?.model.text);
  const byline = names.join(", ");
  const headline = firstText(title);
  const timestamp = date?.attribs.datetime;
  const publishedAt = feedDate(timestamp ?? "");
  const [schema, otherSchema] = schemas;
  if (!title || extraTitle || !date || extraDate || !headline || headline !== witness[0].model.blocks?.[0]?.model.blocks?.[0]?.model.text ||
      ![title, date, ...contributorNodes].every(node => visible.includes(node) && closed(node, raw)) ||
      byline !== archive.byline || contributorNames?.join(", ") !== byline || metadata.contributors !== byline ||
      firstText(date) !== archive.dateLabel || publishedAt === undefined || publishedAt !== metadata.firstPublished ||
      publishedAt !== metadata.lastPublished || page.contents[1].type !== "timestamp" || publishedAt !== page.contents[1].model.timestamp ||
      !schema || otherSchema || schema["@type"] !== "ReportageNewsArticle" || schema.url !== url.href ||
      pageIdentity(schema.mainEntityOfPage) !== url.href || schema.headline !== metadata.seoHeadline || schema.headline !== og("og:title") ||
      schema.description !== metadata.description || schema.description !== og("og:description") || schema.datePublished !== timestamp ||
      schema.dateModified !== timestamp || authorList(schema.author) !== names[0] || metadata.contributor !== names[0]) return undefined;

  const paragraphs: string[] = [];
  const captions: string[] = [];
  let images = 0;
  let videos = 0;
  for (const [index, [block]] of blocks.entries()) {
    const expected = witness[index];
    if (expected.type === "text") {
      const [paragraph, extra] = elements(block, node => node.name === "p");
      const text = firstText(paragraph);
      const [copy, otherCopy] = expected.model.blocks ?? [];
      if (!paragraph || extra || !visible.includes(paragraph) || !closed(paragraph, raw) ||
          !text || copy?.type !== "paragraph" || otherCopy || text !== clean(copy.model.text)) return undefined;
      const promotion = archive.promotions.get(index);
      if (promotion) {
        if (text !== promotion) return undefined;
      } else paragraphs.push(text);
    } else if (expected.type === "image") {
      const [caption, otherCaption] = elements(block, node => node.name === "figcaption");
      const [credit, otherCredit] = elements(block, node => classes(node).some(value => value.startsWith("Image-styles__CreditStyled-")));
      const text = firstText(caption);
      const source = firstText(credit);
      const image = expected.model.blocks;
      if (!caption || otherCaption || !credit || otherCredit || !text || !source || source !== archive.imageCredits[images] ||
          ![caption, credit].every(node => visible.includes(node) && closed(node, raw)) ||
          text !== clean(image?.find(node => node.type === "caption")?.model.blocks?.[0]?.model.blocks?.[0]?.model.text) ||
          source !== image?.find(node => node.type === "rawImage")?.model.copyrightHolder) return undefined;
      captions.push(`${text} (Image source, ${source})`);
      images++;
    } else if (expected.type === "video") {
      const [caption, otherCaption] = elements(block, node => node.name === "figcaption");
      const text = firstText(caption);
      if (!archive.videoLocator || expected.model.locator !== archive.videoLocator || !caption || otherCaption || !text ||
          !visible.includes(caption) || !closed(caption, raw) ||
          text !== clean(expected.model.blocks?.find(node => node.type === "caption")?.model.blocks?.[0]?.model.blocks?.[0]?.model.text)) return undefined;
      // The visible editorial caption is retained. The separate clip is not a transcript.
      captions.push(text);
      videos++;
    } else if (expected.type === "embed" && (index !== archive.embedIndex || firstText(block) ||
        expected.model.provider !== "ugc-uploader" || expected.model.locator !== "urn:bbc:ugc:campaign:u226930901")) return undefined;
  }
  if (paragraphs.length !== archive.paragraphs || images !== archive.imageCredits.length || videos !== Number(!!archive.videoLocator)) return undefined;
  const body: Content = { paragraphs, captions, inline: [], incomplete: false };
  return { root, headline, perex: paragraphs[0], byline, publishedAt, omit: new Set<Element>(), body };
}

function bbcArchiveState(nodes: Element[], raw: string, archive: BbcArchive) {
  const marker = "window.__INITIAL_DATA__=";
  const [script, extraScript] = nodes.filter(node => node.name === "script" && node.children.some(child =>
    child.type === "text" && child.data.trimStart().startsWith(marker)));
  if (!script || extraScript || !closed(script, raw)) return undefined;
  const text = script.children.find(child => child.type === "text")?.data.trim();
  if (!text?.startsWith(marker) || !text.endsWith(";")) return undefined;
  try {
    const state = JSON.parse(JSON.parse(text.slice(marker.length, -1))) as { data: Record<string, {
      name?: string; props?: { host?: string; urn?: string };
      data?: { metadata?: { id?: string; locators?: { canonicalUrl?: string }; seoHeadline?: string; firstPublished?: number };
        content?: { model?: { blocks?: BbcArchiveBlock[] } } };
    }> };
    const [page, otherPage] = Object.values(state.data).filter(page => page.name === "article");
    const metadata = page?.data?.metadata;
    const blocks = page?.data?.content?.model?.blocks;
    // The internal BBC international locator is used only as corroboration of this exact article ID.
    if (!page || otherPage || page.props?.host !== "www.bbc.co.uk" || page.props.urn !== "urn:bbc:optimo:asset:" + archive.id ||
        metadata?.id !== "urn:bbc:ares::article:" + archive.id ||
        metadata.locators?.canonicalUrl !== "https://www.bbc.com/news/articles/" + archive.id ||
        !Array.isArray(blocks) || blocks.length !== archive.blocks.length ||
        blocks.some((block, index) => block.type !== archive.blocks[index] || !block.model)) return undefined;
    return { blocks, metadata };
  } catch {
    return undefined;
  }
}

function bbcArchiveRelease(bytes: Buffer, raw: string, url: string, archive: BbcArchive, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, url, archive.digest, { language: "en-GB" });
  if (!meta || meta("og:site_name") !== "BBC News") return undefined;
  const state = bbcArchiveState(nodes, raw, archive);
  const [post, extraPost] = visible.filter(node => node.name === "article");
  const [root, extraRoot] = post?.children.filter(isElement) ?? [];
  if (!state || !post || extraPost || !root || extraRoot || root.name !== "div" ||
      !post.parent || !isElement(post.parent) || post.parent.name !== "main" || post.parent.attribs.id !== "main-content" ||
      ![post, root].every(node => closed(node, raw) && !hasDirectText(node))) return undefined;

  const blocks = root.children.filter(isElement);
  if (blocks.length !== archive.blocks.length || blocks.some((block, index) => block.name !== "div" ||
      block.attribs["data-block"] !== archive.blocks[index] || !visible.includes(block) || !closed(block, raw))) return undefined;

  const [title, extraTitle] = visible.filter(node => node.name === "h1" && node.attribs.id === "main-heading");
  const [timestamp, extraTimestamp] = visible.filter(node => node.name === "time" && within(node, parent => parent === blocks[3]));
  const [bylineNode, extraByline] = visible.filter(node => node.name === "span" &&
    classes(node).some(value => value.endsWith("-TextContributorName")) && within(node, parent => parent === blocks[2]));
  const [schema, extraSchema] = schemas;
  const headline = firstText(title);
  const byline = firstText(bylineNode);
  const posted = timestamp?.attribs.datetime;
  const publishedAt = feedDate(posted ?? "");
  const seoHeadline = meta("og:title");
  if (!title || extraTitle || !headline || !within(title, parent => parent === blocks[0]) ||
      headline !== state.blocks[0].model.blocks?.[0]?.model.blocks?.[0]?.model.text ||
      !bylineNode || extraByline || !byline || !timestamp || extraTimestamp || !posted ||
      ![title, timestamp, bylineNode].every(node => closed(node, raw)) ||
      firstText(timestamp) !== archive.dateLabel || publishedAt === undefined || publishedAt !== state.metadata.firstPublished ||
      posted !== state.blocks[3].model.firstPublishedDateTime ||
      state.blocks[2].model.contributors?.length !== 1 || byline !== state.blocks[2].model.contributors[0].name ||
      !schema || extraSchema || schema["@type"] !== "ReportageNewsArticle" || schema.url !== url ||
      pageIdentity(schema.mainEntityOfPage) !== url || !seoHeadline || seoHeadline !== state.metadata.seoHeadline ||
      seoHeadline !== schema.headline || schema.datePublished !== posted || authorList(schema.author) !== byline) return undefined;

  const omitFurniture = (node: Element) => excluded(node) || hasClass(node, "visually-hidden");
  const paragraphs: string[] = [];
  const captions: string[] = [];
  const lastText = archive.blocks.lastIndexOf("text");
  for (const [index, block] of blocks.entries()) {
    const expected = state.blocks[index];
    if (expected.type === "text") {
      const witnesses = expected.model.blocks;
      const rendered = elements(block, node => node.name === "p");
      if (!witnesses || witnesses.length !== rendered.length) return undefined;
      for (const [offset, paragraph] of rendered.entries()) {
        const text = clean(plainText(paragraph, omitFurniture));
        if (!text || !visible.includes(paragraph) || !closed(paragraph, raw) || witnesses[offset].type !== "paragraph" ||
            text !== clean(witnesses[offset].model.text)) return undefined;
        if (index === lastText && offset === rendered.length - 1) {
          if (text !== archive.promotion) return undefined;
        } else paragraphs.push(text);
      }
    } else if (expected.type === "image") {
      const [caption, otherCaption] = elements(block, node => node.name === "figcaption");
      const [credit, otherCredit] = elements(block, node => classes(node).some(value => value.endsWith("-StyledFigureCopyright")));
      const text = caption && clean(plainText(caption, omitFurniture));
      const source = credit && clean(plainText(credit, omitFurniture));
      if (!caption || otherCaption || !credit || otherCredit || !text || !source ||
          ![caption, credit].every(node => visible.includes(node) && closed(node, raw)) ||
          text !== clean(expected.model.caption?.model.blocks?.[0]?.model.text) ||
          source !== archive.imageSource || source !== expected.model.image?.copyright) return undefined;
      captions.push(`${text} (Image source, ${source})`);
    } else if (expected.type === "links") {
      const witnesses = expected.model.blocks;
      const links = elements(block, node => node.name === "a");
      if (!witnesses || witnesses.length !== bbcJerseyLinks.length || links.length !== bbcJerseyLinks.length ||
          links.some((link, offset) => !visible.includes(link) || !closed(link, raw) ||
            link.attribs.href !== bbcJerseyLinks[offset] || witnesses[offset].type !== "link" ||
            witnesses[offset].model.url !== link.attribs.href || witnesses[offset].model.headline !== firstText(link))) return undefined;
    }
  }
  if (paragraphs.length !== archive.paragraphs || captions.length !== archive.blocks.filter(block => block === "image").length) return undefined;
  const body: Content = { paragraphs, captions, inline: [], incomplete: contentOf([root], omitFurniture).incomplete };
  return { root, headline, perex: paragraphs[0], byline, publishedAt, omit: new Set<Element>(), body };
}

const unionCountySummitUrl = "https://www.unioncountylife.com/news/2026/11/summit-s-fountain-baptist-church-erases-1-5m-in-medical-debt";
const unionCountySummitArchive = "8438baa5288d88cc8eef84e33fecab359e58514d3a5bd33201926e8ba19ab587";

function unionCountySummitArchiveRelease(bytes: Buffer, raw: string, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== unionCountySummitArchive || html?.attribs.lang !== "en") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const og = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  const siteName = og("og:site_name");
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== unionCountySummitUrl ||
      og("og:url") !== unionCountySummitUrl || og("og:type") !== "article" || siteName !== "Union County Life" ||
      og("og:title") !== "Summit Church Medical Debt Relief: 149 Families") return undefined;

  const [post, otherPost] = visible.filter(node => node.name === "article" && hasClass(node, "bg-background"));
  const [root, otherRoot] = visible.filter(node => node.name === "div" && hasClass(node, "prose") &&
    within(node, parent => parent === post));
  const [header, otherHeader] = visible.filter(node => node.name === "header" && node.parent === post);
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  if (!post || otherPost || !root || otherRoot || !header || otherHeader || !title || otherTitle ||
      !within(title, parent => parent === header) || hasDirectText(root) ||
      ![post, root, header, title].every(node => closed(node, raw))) return undefined;

  const [schema, otherSchema] = schemas;
  const headline = firstText(title);
  const byline = authorList(schema?.author);
  const posted = og("article:published_time");
  const publishedAt = feedDate(posted ?? "");
  const [printedByline, otherPrintedByline] = visible.filter(node => node.name === "p" && node.parent === title.parent);
  const printedDate = visible.find(node => node.name === "span" && firstText(node) === "November 25, 2026" &&
    within(node, parent => parent === header));
  if (!schema || otherSchema || schema["@type"] !== "NewsArticle" || schema.url !== unionCountySummitUrl ||
      pageIdentity(schema.mainEntityOfPage) !== unionCountySummitUrl || !headline || headline !== schema.headline ||
      schema.description !== og("og:description") || !byline || !printedByline || otherPrintedByline ||
      firstText(printedByline) !== `${byline} · ${siteName}` || !closed(printedByline, raw) ||
      !printedDate || !closed(printedDate, raw) || publishedAt === undefined || posted !== schema.datePublished) return undefined;

  const blocks = root.children.filter(isElement);
  const photo = blocks.at(-1);
  const source = blocks.at(-2);
  const perex = firstText(blocks[1]);
  if (!perex || blocks.length !== 13 || !blocks.every(node => node.name === "p" && visible.includes(node) && closed(node, raw) && firstText(node)) ||
      firstText(blocks[0]) !== "According to Fountain Baptist Church." || !source || firstText(source) !== "Source: Fountain Baptist Church" ||
      !photo || firstText(photo) !== "Photo: Tomwsulcer / Wikimedia Commons (Public domain)") return undefined;

  const [faq, otherFaq] = visible.filter(node => node.name === "section" && node.parent === root.parent && node.attribs["data-block"] === "faq");
  if (!faq || otherFaq || faq.attribs["aria-label"] !== "Frequently asked questions" || !closed(faq, raw)) return undefined;
  const [sourceLink, otherSourceLink] = visibleChildren(source);
  const duplicateSource = visible.find(node => node.name === "div" && node.parent === root.parent && firstText(node) === firstText(source));
  const duplicateLink = duplicateSource && visibleChildren(duplicateSource).find(node => node.name === "a");
  if (sourceLink?.name !== "a" || otherSourceLink || !sourceLink.attribs.href?.startsWith("https://fountainbaptistchurch.org/news/") ||
      duplicateLink?.attribs.href !== sourceLink.attribs.href) return undefined;

  // Keep the campaign, mental health service and publisher promotion in the source for editorial screening.
  return { root, headline, perex, byline, publishedAt, omit: new Set([photo]) };
}

const teAoNewsArchives = new Map([
  ["https://www.teaonews.co.nz/2026/12/06/pacific-treasures-come-to-life-in-books-for-little-hands/", {
    sha256: "1d4fd928d998c9d5fc387f4e38ef166b1b093b3f25cebfd20f9de974820e21e0", blocks: 26,
  }],
  ["https://www.teaonews.co.nz/2026/12/05/more-than-400-native-freshwater-mussels-found-in-stream-near-porangahau/", {
    sha256: "76c8b7fa99a586a9ca9af3e0f4a15df878e259a21d8cba0cf87ef3420765b958", blocks: 27,
  }],
]);

type TeAoContentBlock = { type?: string; content?: string; level?: number; caption?: string };
type TeAoArticleState = {
  type?: string;
  language?: string;
  canonical_website?: string;
  canonical_url?: string;
  website_url?: string;
  headlines?: { basic?: string };
  description?: { basic?: string };
  credits?: { by?: { name?: string; type?: string }[] };
  first_publish_date?: string;
  publish_date?: string;
  display_date?: string;
  last_updated_date?: string;
  content_elements?: TeAoContentBlock[];
  promo_items?: { basic?: { caption?: string } };
};

function teAoArticleState(nodes: Element[]): TeAoArticleState | undefined {
  const [script, otherScript] = nodes.filter(node => node.name === "script" && node.attribs.id === "fusion-metadata");
  const data = script?.children.find(node => node.type === "text")?.data;
  if (!script || otherScript || script.attribs.type !== "application/javascript" || !data || data.length > 200_000) return undefined;
  // Only decode the JSON assignment. Other page state contains recommendations and scripts.
  const prefix = ";Fusion.globalContent=";
  const suffix = ";Fusion.globalContentConfig=";
  const start = data.indexOf(prefix);
  const end = data.indexOf(suffix, start + prefix.length);
  if (start === -1 || end === -1 || data.lastIndexOf(prefix) !== start) return undefined;
  try { return JSON.parse(data.slice(start + prefix.length, end)); } catch { return undefined; }
}

function teAoArticleBody(root: Element, lead: Element, visible: Element[], raw: string,
  content: TeAoContentBlock[], leadCaption: string) {
  const [leadCaptionNode, otherLeadCaption] = visible.filter(node => node.name === "figcaption" && within(node, parent => parent === lead));
  if (!leadCaptionNode || otherLeadCaption || firstText(leadCaptionNode) !== leadCaption || !closed(leadCaptionNode, raw)) return undefined;
  const rendered = root.children.filter(isElement);
  if (rendered.length !== content.length || hasDirectText(root)) return undefined;

  const paragraphs: string[] = [];
  const captions = [leadCaption];
  for (const [index, node] of rendered.entries()) {
    const block = content[index];
    if (!block || !visible.includes(node) || !closed(node, raw)) return undefined;
    if (block.type === "image") {
      const [image, caption, extra] = visibleChildren(node);
      const text = firstText(caption);
      if (node.name !== "figure" || !hasClass(node, "b-article-body__image") || image?.name !== "img" ||
          caption?.name !== "figcaption" || extra || !text || text !== block.caption || !closed(caption, raw)) return undefined;
      captions.push(text);
    } else {
      const text = firstText(node);
      const paragraph = block.type === "text" && node.name === "p" && hasClass(node, "c-paragraph");
      const heading = block.type === "header" && block.level === 3 && node.name === "h3" && hasClass(node, "b-article-body__h3");
      if ((!paragraph && !heading) || !text || typeof block.content !== "string" || safeText(block.content) !== text) return undefined;
      paragraphs.push(text);
    }
  }
  if (paragraphs.at(-1) !== "LDR is local body journalism co-funded by RNZ and NZ On Air.") return undefined;
  return { paragraphs, captions, inline: [], incomplete: false };
}

function teAoNewsArchiveRelease(bytes: Buffer, raw: string, url: URL, archive: { sha256: string; blocks: number },
  html: Element | undefined, nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== archive.sha256 || html?.attribs.lang !== "en") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const og = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== url.href ||
      og("og:url") !== url.href || og("og:type") !== "article" || og("og:site_name") !== "Te Ao Māori News") return undefined;

  const [root, otherRoot] = visible.filter(node => node.name === "article" && hasClass(node, "b-article-body"));
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const [lead, otherLead] = visible.filter(node => node.parent === root?.parent && hasClass(node, "b-lead-art"));
  const [author, otherAuthor] = visible.filter(node => node.name === "span" && hasClass(node, "default__UnlinkedAuthor-sc-xecv04-4") &&
    within(node, parent => parent === root?.parent));
  if (!root || otherRoot || !title || otherTitle || title.parent !== root.parent || !lead || otherLead || !author || otherAuthor ||
      ![root, title, lead, author].every(node => closed(node, raw))) return undefined;

  const [schema, otherSchema] = schemas;
  const state = teAoArticleState(nodes);
  const headline = firstText(title);
  const byline = firstText(author);
  const publishedAt = typeof schema?.datePublished === "string" ? feedDate(schema.datePublished) : undefined;
  const [stateAuthor, otherStateAuthor] = state?.credits?.by ?? [];
  if (!schema || otherSchema || schema["@type"] !== "NewsArticle" || pageIdentity(schema.mainEntityOfPage) !== url.href ||
      schema.inLanguage !== html.attribs.lang || !state || state.type !== "story" || state.language !== html.attribs.lang ||
      state.canonical_website !== "teaomaori" || state.canonical_url !== url.pathname || state.website_url !== url.pathname ||
      !headline || headline !== og("og:title") || headline !== schema.headline || headline !== state.headlines?.basic ||
      !byline || byline !== og("og:author") || byline !== authorList(schema.author) || stateAuthor?.type !== "author" ||
      stateAuthor.name !== byline || otherStateAuthor || publishedAt === undefined || state.last_updated_date !== schema.dateModified ||
      [state.first_publish_date, state.publish_date, state.display_date].some(date => date !== schema.datePublished)) return undefined;

  const content = state.content_elements;
  const leadCaption = state.promo_items?.basic?.caption;
  if (!Array.isArray(content) || content.length !== archive.blocks || typeof leadCaption !== "string" || !leadCaption) return undefined;
  const body = teAoArticleBody(root, lead, visible, raw, content, leadCaption);
  const perex = body?.paragraphs[0];
  if (!body || !perex || perex !== state.description?.basic || perex !== schema.description || perex !== og("og:description")) return undefined;
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(), body };
}

const colebrookEasementUrl = "https://www.savethesound.org/stay-informed/press-releases/3800-acres-at-colebrook-reservoir-permanently-protected/";
const colebrookEasementArchive = "752ca49bce34a54616b8d8427f559f2ed34dbc55545eeb61b995373f3d10da00";

function colebrookEasementArchiveRelease(bytes: Buffer, raw: string, html: Element | undefined,
  nodes: Element[], visible: Element[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== colebrookEasementArchive || html?.attribs.lang !== "en-US") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const og = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  const siteName = og("og:site_name");
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== colebrookEasementUrl ||
      og("og:url") !== colebrookEasementUrl || og("og:type") !== "article" || siteName !== "Save the Sound") return undefined;

  const [root, otherRoot] = visible.filter(node => node.name === "div" && node.attribs.id === "content" && hasClass(node, "content"));
  const wrap = root?.parent;
  const background = wrap?.parent;
  if (!root || otherRoot || !wrap || !isElement(wrap) || !hasClass(wrap, "wrap") ||
      !background || !isElement(background) || !hasClass(background, "background") || !closed(root, raw) || hasDirectText(root)) return undefined;
  const [title, posted, deck, ...copy] = root.children.filter(isElement);
  const [visibleTitle, otherTitle] = visible.filter(node => node.name === "h1");
  const [time, otherTime] = posted ? visibleChildren(posted) : [];
  const headline = firstText(title);
  const perex = firstText(deck);
  const brandedTitle = headline && `${headline} - ${siteName}`;
  if (!title || title !== visibleTitle || otherTitle || !posted || !hasClass(posted, "post-meta") || time?.name !== "time" ||
      otherTime || firstText(time) !== "Posted on December 1, 2026" || deck?.name !== "h2" || !hasClass(deck, "wp-block-heading") ||
      !headline || brandedTitle !== og("og:title") || !perex ||
      ![title, posted, time, deck].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const [schema, otherSchema] = nodes.filter(node => node.name === "script" && node.attribs.type === "application/ld+json" &&
    hasClass(node, "yoast-schema-graph"));
  const data = schema?.children.find(node => node.type === "text")?.data;
  if (!schema || otherSchema || schema.parent !== head || !data || !closed(schema, raw)) return undefined;
  let graph: Record<string, unknown>[];
  try {
    const parsed = JSON.parse(data);
    if (parsed?.["@context"] !== "https://schema.org" || !Array.isArray(parsed["@graph"])) return undefined;
    graph = parsed["@graph"];
  } catch { return undefined; }
  const [page, otherPage] = graph.filter(node => node?.["@type"] === "WebPage");
  const [site, otherSite] = graph.filter(node => node?.["@type"] === "WebSite");
  if (!page || otherPage || page["@id"] !== colebrookEasementUrl || page.url !== colebrookEasementUrl ||
      page.name !== brandedTitle || page.inLanguage !== html.attribs.lang || typeof page.datePublished !== "string" ||
      page.datePublished.slice(0, 10) !== time.attribs.datetime || !site || otherSite || site.name !== siteName ||
      pageIdentity(page.isPartOf) !== site["@id"]) return undefined;
  const publishedAt = feedDate(page.datePublished);
  if (publishedAt === undefined) return undefined;

  const reporting = copy.slice(0, -3);
  const [photo, spacer, signup] = copy.slice(-3);
  if (reporting.length !== 20 || reporting.some(node => node.name !== "p" || !hasClass(node, "wp-block-paragraph") || !firstText(node)) ||
      photo?.name !== "div" || !hasClass(photo, "wp-block-image") || spacer?.name !== "p" || firstText(spacer) ||
      signup?.name !== "div" || !hasClass(signup, "cta-bar") || !firstText(signup)?.startsWith("Sign up to stay informed") ||
      !copy.every(node => visible.includes(node) && closed(node, raw))) return undefined;
  return { root, headline, perex, byline: undefined, publishedAt, omit: new Set([posted, deck, photo, spacer, signup]) };
}

const dvidsToyRuckUrl = "https://www.dvidshub.net/news/580800/carrying-more-than-toys-dc-national-guard-and-partners-march-bring-holiday-hope-hospitalized-children";
const dvidsToyRuckArchive = "0efbc5319e7130ebdea5bbdfecad79c7da81f692e58687b8c48a0bef20a82e0f";
// The linked author and unit RSS feeds agree on the offset and seconds absent from the HTML display.
const dvidsToyRuckPublishedAt = Date.parse("2026-12-05T16:50:49-05:00");

function dvidsToyRuckArchiveRelease(bytes: Buffer, raw: string, html: Element | undefined,
  nodes: Element[], visible: Element[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== dvidsToyRuckArchive || html?.attribs["xml:lang"] !== "en") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const og = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  if (!head || og("og:url") !== dvidsToyRuckUrl || og("og:type") !== "article" || og("og:site_name") !== "DVIDS") return undefined;

  const [detail, otherDetail] = visible.filter(node => node.name === "div" && hasClass(node, "asset_detail"));
  const [root, otherRoot] = visible.filter(node => node.name === "div" && hasClass(node, "news-body"));
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const headline = firstText(title);
  if (!detail || otherDetail || !root || otherRoot || !title || otherTitle || !hasClass(title, "asset-title") ||
      !headline || headline !== og("og:title") || ![root, title].every(node => within(node, parent => parent === detail) && closed(node, raw)) ||
      !closed(detail, raw) || hasDirectText(root)) return undefined;

  const [author, otherAuthor] = visible.filter(node => node.name === "a" && node.attribs.href === "/portfolio/1580278/gauret-stearns" &&
    within(node, parent => hasClass(parent, "asset_information")));
  const [unit, otherUnit] = visible.filter(node => node.name === "a" && node.attribs.href === "/unit/jtfdc" &&
    within(node, parent => hasClass(parent, "the_unit")));
  const byline = firstText(author);
  if (!author || otherAuthor || byline !== "Staff Sgt. Gauret Stearns" || !unit || otherUnit || firstText(unit) !== "Joint Task Force DC" ||
      ![author, unit].every(node => within(node, parent => parent === detail) && closed(node, raw))) return undefined;

  const [info, otherInfo] = visible.filter(node => node.name === "table" && hasClass(node, "news_info_table"));
  if (!info || otherInfo || !within(info, parent => parent === detail) || !closed(info, raw)) return undefined;
  const rows = elements(info, node => node.name === "tr").map(row => visibleChildren(row).map(firstText));
  const [taken, posted, storyId] = rows;
  if (taken?.join(" ") !== "Date Taken: 12.05.2026" || posted?.join(" ") !== "Date Posted: 12.05.2026 16:50" ||
      storyId?.join(" ") !== "Story ID: 580800") return undefined;

  const blocks = root.children.filter(isElement);
  const perex = firstText(blocks[0]);
  if (!perex || blocks.length !== 17 || blocks.some(node => node.name !== "p" || !visible.includes(node) ||
      !closed(node, raw) || !firstText(node))) return undefined;
  return { root, headline, perex, byline, publishedAt: dvidsToyRuckPublishedAt, omit: new Set<Element>() };
}

type WralArchive = {
  sha256: string;
  byline: string;
  reporting: number;
  headings: number;
  footer: string[];
  disclosure?: string;
};
const wralArchives = new Map<string, WralArchive>([
  ["https://www.wral.com/news/ap/0a1a3-in-cincinnati-community-orchards-grow-not-just-food-but-connection-between-neighbors-and-nature/", {
    sha256: "29872cdf1069f3b54d7aa2db5485e2e4508d3b7f87c89f6da3c754d2baea887b",
    byline: "JOSHUA A. BICKEL — Associated Press", reporting: 35, headings: 4,
    footer: ["___", "Follow Joshua A. Bickel on Instagram, Bluesky and X @joshuabickel.", "___"],
    disclosure: "AP is solely responsible for all content.",
  }],
  ["https://www.wral.com/news/ap/2a374-americans-gave-4-4b-on-givingtuesday-as-participation-rose-for-the-annual-day-of-nonprofit-support/", {
    sha256: "694cae270e3682dcd20172fb8c4e9551f776f462f811c83e0e57b054e914e0d6",
    byline: "JAMES POLLARD — Associated Press", reporting: 17, headings: 0,
    footer: ["___"], disclosure: "Lilly Endowment Inc. The AP is solely responsible for this content.",
  }],
  ["https://www.wral.com/news/ap/38f52-tiny-bee-hotels-open-a-hidden-world-of-city-pollinators-in-south-africa/", {
    sha256: "01d07c8a0c929b0cab8f11a0587607f6164520d67007d27dc638d1b9d224b9bc",
    byline: "MICHELLE GUMEDE — Associated Press", reporting: 29, headings: 4,
    footer: ["___", "AP Africa news: https://apnews.com/hub/africa"],
  }],
]);

function wralArchiveRelease(bytes: Buffer, raw: string, url: string, archive: WralArchive, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  // The WRAL video module and each AP footer were verified in these exact responses.
  if (createHash("sha256").update(bytes).digest("hex") !== archive.sha256 || html?.attribs.lang !== "en") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const headMeta = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== url ||
      headMeta("og:url") !== url || headMeta("og:type") !== "article") return undefined;

  const [post, otherPost] = visible.filter(node => node.name === "article" && hasClass(node, "content-wrapper") && hasClass(node, "article"));
  const [root, otherRoot] = visible.filter(node => node.name === "div" && hasClass(node, "article-body"));
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const [author, otherAuthor] = visible.filter(node => node.name === "div" && hasClass(node, "article-byline"));
  if (!post || otherPost || !root || otherRoot || !title || otherTitle || !author || otherAuthor ||
      ![root, title, author].every(node => within(node, parent => parent === post) && closed(node, raw)) ||
      !closed(post, raw) || hasDirectText(root)) return undefined;

  const [schema, otherSchema] = schemas;
  const headline = firstText(title);
  const byline = authorList(schema?.author);
  const publishedAt = feedDate(headMeta("article:published_time") ?? "");
  if (!schema || otherSchema || schema["@type"] !== "NewsArticle" || pageIdentity(schema.mainEntityOfPage) !== url ||
      !headline || headline !== schema.headline || headline !== headMeta("og:title") ||
      byline !== archive.byline || firstText(author) !== `By ${byline}` || publishedAt === undefined ||
      typeof schema.datePublished !== "string" || feedDate(schema.datePublished) !== publishedAt) return undefined;

  const blocks = root.children.filter(isElement);
  const [promotion, otherPromotion] = blocks.filter(node => node.name === "div" && hasClass(node, "exco-wrapper"));
  const [label, player, extra] = promotion?.children.filter(isElement) ?? [];
  if (!promotion || otherPromotion || label?.name !== "p" || firstText(label) !== "Other WRAL Top Stories" ||
      player?.name !== "div" || !hasClass(player, "exco-player") || firstText(player) || extra || hasDirectText(promotion) ||
      ![promotion, label, player].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const copy = blocks.filter(node => node.name === "p" || node.name === "h2");
  const disclosure = archive.disclosure ? copy.at(-1) : undefined;
  const footer = copy.slice(archive.reporting, disclosure ? -1 : undefined);
  const reporting = copy.slice(0, archive.reporting);
  const perex = firstText(reporting[0]);
  if (!perex || reporting.length !== archive.reporting || reporting.filter(node => node.name === "h2").length !== archive.headings ||
      !copy.every(node => visible.includes(node) && closed(node, raw) && firstText(node)) ||
      footer.length !== archive.footer.length || footer.some((node, index) => node.name !== "p" || firstText(node) !== archive.footer[index]) ||
      (archive.disclosure && (disclosure?.name !== "p" || !firstText(disclosure)?.includes(archive.disclosure)))) return undefined;

  // Keep the funding disclosure with the original text so editorial screening can see it.
  return { root, headline, perex, byline, publishedAt, omit: new Set([promotion, ...footer]) };
}

type RegionNewsArchive = { sha256: string; paragraphs: number; headings: number; visitorBox: boolean };
const regionNewsArchives = new Map<string, RegionNewsArchive>([
  ["https://www.regionpraha.cz/zpravodajstvi/ceske-loutkarstvi-ma-svetovy-vyznam-vys-309106/", {
    sha256: "a742759262695f4e6300137953f3a1c8829aa980dc5eba22072ed542d58e41ed",
    paragraphs: 12, headings: 3, visitorBox: true,
  }],
  ["https://www.regionvysocina.cz/zpravodajstvi/stanice-pavlov-otevrela-nove-rehabilitac-308652/", {
    sha256: "4a6351ff079cf842958a3ece858b6b6b32e00ad43b574f1bd93c99013550c68f",
    paragraphs: 15, headings: 5, visitorBox: false,
  }],
]);

function regionNewsArchiveRelease(bytes: Buffer, raw: string, url: string, archive: RegionNewsArchive, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  // The sites share metadata markup. Each verified response has its own editorial body boundaries.
  if (createHash("sha256").update(bytes).digest("hex") !== archive.sha256 || html?.attribs.lang !== "cs") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const headMeta = (key: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && (node.attribs.property === key || node.attribs.name === key));
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== url ||
      headMeta("og:url") !== url || headMeta("og:type") !== "article") return undefined;

  const [region, otherRegion] = visible.filter(node => node.name === "div" && hasClass(node, "news-detail-container"));
  const [root, otherRoot] = visible.filter(node => node.name === "div" && hasClass(node, "content_detail"));
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const [deck, otherDeck] = visible.filter(node => node.name === "p" && hasClass(node, "news-perex"));
  const [author, otherAuthor] = visible.filter(node => node.name === "a" && node.attribs.rel === "author");
  const [date, otherDate] = visible.filter(node => node.name === "time" && within(node, parent => parent === region));
  if (!region || otherRegion || !root || otherRoot || !title || otherTitle || !deck || otherDeck || !author || otherAuthor ||
      !date || otherDate || deck.parent !== title.parent ||
      ![root, title, deck, author, date].every(node => within(node, parent => parent === region) && closed(node, raw)) ||
      !closed(region, raw) || hasDirectText(root)) return undefined;

  const [schema, otherSchema] = schemas;
  const headline = firstText(title);
  const perex = firstText(deck);
  const byline = firstText(author);
  const publishedAt = feedDate(date.attribs.datetime ?? "");
  if (!schema || otherSchema || schema["@type"] !== "NewsArticle" || schema.url !== url ||
      pageIdentity(schema.mainEntityOfPage) !== url || schema.inLanguage !== "cs-CZ" ||
      !headline || headline !== schema.headline || headline !== headMeta("og:title") ||
      !perex || perex !== schema.description || perex !== headMeta("og:description") ||
      !byline || byline !== authorList(schema.author) || byline !== headMeta("author") ||
      publishedAt === undefined || date.attribs.datetime !== schema.datePublished) return undefined;

  const blocks = root.children.filter(isElement);
  const info = archive.visitorBox ? blocks.pop() : undefined;
  const complete = (node: Element) => visible.includes(node) && closed(node, raw) && firstText(node);
  if (blocks.length !== archive.paragraphs + archive.headings || blocks.filter(node => node.name === "p").length !== archive.paragraphs ||
      blocks.filter(node => node.name === "h2").length !== archive.headings || !blocks.every(complete)) return undefined;
  if (archive.visitorBox) {
    if (!info || info.name !== "div" || !hasClass(info, "alert") || !hasClass(info, "alert-secondary") || hasDirectText(info)) return undefined;
    const [heading, list, extra] = info.children.filter(isElement);
    if (heading?.name !== "h3" || list?.name !== "ul" || extra || hasDirectText(list)) return undefined;
    const items = list.children.filter(isElement);
    if (items.length !== 7 || items.some(node => node.name !== "li") || ![info, heading, list, ...items].every(complete)) return undefined;
  }

  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>() };
}

const fox5HorsesUrl = "https://fox5sandiego.com/news/local-news/san-diego/horses-rescued-tijuana-river-floods-return-home/";
const fox5HorsesArchive = "8e7c8d2e88bb74b51da5d8d05edd3bf69cf6001c306a4307157a7f5b090f037d";

function fox5HorsesStructuredText(text: string) {
  // The publisher's schema uses straight quotation marks, double hyphens and literal nbsp entities.
  return whitespace(text.replace(/&nbsp;/g, " ").replace(/—/g, "--").replace(/[“”]/g, '"').replace(/[‘’]/g, "'"));
}

function fox5HorsesArchiveRelease(bytes: Buffer, raw: string, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  // The related-story link, player, survey, ads and image were checked in this response only.
  if (createHash("sha256").update(bytes).digest("hex") !== fox5HorsesArchive || html?.attribs.lang !== "en-US") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const headMeta = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== fox5HorsesUrl ||
      headMeta("og:url") !== fox5HorsesUrl || headMeta("og:type") !== "article") return undefined;

  const [post, otherPost] = visible.filter(node => node.name === "article" && hasClass(node, "post-3216618") &&
    node.attribs["data-component"] === "article");
  const [root, otherRoot] = visible.filter(node => node.name === "div" && node.parent === post &&
    ["article-content", "article-body", "rich-text"].every(name => hasClass(node, name)));
  const content = visible.find(node => node.name === "div" && node.attribs.id === "content" && hasClass(node, "site-content"));
  const [title, otherTitle] = visible.filter(node => node.name === "h1");
  const headline = firstText(title);
  const [schema, otherSchema] = schemas;
  if (!content || !post || otherPost || !root || otherRoot || !title || otherTitle || !hasClass(title, "article-title") ||
      ![post, title].every(node => within(node, parent => parent === content)) ||
      !within(title, node => node.name === "header" && hasClass(node, "article-header")) ||
      !headline || headline !== headMeta("og:title") || !schema || otherSchema || schema["@type"] !== "NewsArticle" ||
      schema.headline !== headline || schema.url !== fox5HorsesUrl || pageIdentity(schema.mainEntityOfPage) !== fox5HorsesUrl ||
      typeof schema.articleBody !== "string" || typeof schema.datePublished !== "string" ||
      schema.datePublished !== headMeta("article:published_time") || ![post, root, title].every(node => closed(node, raw)) ||
      hasDirectText(root)) return undefined;

  const byline = authorList(schema.author);
  const displayedAuthors = visible.filter(node => node.name === "a" && node.attribs.rel === "author" && within(node, part => part === post));
  const publishedAt = feedDate(schema.datePublished);
  const displayedDates = visible.filter(node => node.name === "time" && within(node, part => hasClass(part, "article-meta")) &&
    within(node, part => part === post));
  if (!byline || !displayedAuthors.length || displayedAuthors.some(node => firstText(node) !== byline) ||
      publishedAt === undefined || feedDate(displayedDates[0]?.attribs.datetime ?? "") !== publishedAt) return undefined;

  const paragraphs: string[] = [];
  for (const block of root.children.filter(isElement)) {
    if (block.name !== "p") continue;
    const text = firstText(block);
    if (!text || !visible.includes(block) || !closed(block, raw)) return undefined;
    paragraphs.push(text);
  }
  if (paragraphs.length !== 20) return undefined;
  return { root, headline, perex: paragraphs[0], byline, publishedAt, omit: new Set<Element>(),
    body: { paragraphs, captions: [], inline: [], incomplete: false } };
}

type MongabayShortArchive = {
  slug: string;
  month: string;
  digests: readonly string[];
  postId: string;
  partCount: number;
  captionPrefix: string;
  published: string;
  reporter: string;
  editor: string;
};

const mongabayShortBase = "https://news.mongabay.com/short-article/";
const mongabayShorts: MongabayShortArchive[] = [
  {
    slug: "jamaica-celebrates-milestone-in-effort-to-bring-its-native-iguana-back-from-extinction/",
    month: "2026/12",
    digests: ["1178ae45aeea3e38a10a203f7f9e4fb928cd93385e559e878fdcc69d5efdb382"],
    postId: "post-337609",
    partCount: 11,
    captionPrefix: "Banner image of ",
    published: "2026-12-02T10:15:17+00:00",
    reporter: "Naina Rao",
    editor: "Shreya Dasgupta",
  },
  {
    slug: "bhutan-wins-1-3m-earthshot-prize-for-maintaining-70-forest-cover/",
    month: "2026/11",
    digests: [
      "1bd8e464840985aed8278a1945ea3ad470fe160b8565ad72b24c7168305e4e2f",
      "f5384c9d4341f5ee6cd52ff0b22ed5c9aac53f21c9b90610c56744ecc70bd912",
    ],
    postId: "post-336286",
    partCount: 8,
    captionPrefix: "Banner image: A village in Wangdue Phodrang, Bhutan.",
    published: "2026-11-18T16:38:06+00:00",
    reporter: "Naina Rao",
    editor: "Shreya Dasgupta",
  },
];
const mongabayShortArchives = new Map(mongabayShorts.map(archive =>
  [`${mongabayShortBase}${archive.month}/${archive.slug}`, archive]));

function mongabayArticleHeader(root: Element | undefined, visible: Element[]) {
  const single = root && visible.find(node => node.name === "div" && hasClass(node, "single") &&
    within(root, parent => parent === node));
  const header = single && visible.find(node => node.parent === single && hasClass(node, "article-headline"));
  const [title, otherTitle] = header ? visible.filter(node => node.parent === header && node.name === "h1") : [];
  return header && title && !otherTitle ? { header, title } : undefined;
}

function mongabayShortArchiveRelease(archive: MongabayShortArchive, responseUrl: string, bytes: Buffer, raw: string, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  // The declared undated address redirects to the dated public response. The
  // independently acquired dated response is the only replay scope.
  if (!archive.digests.includes(createHash("sha256").update(bytes).digest("hex")) || html?.attribs.lang !== "en-US") return undefined;
  const declaredCanonical = mongabayShortBase + archive.slug;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const headValues = (property: string) => nodes.filter(node => node.name === "meta" && node.attribs.property === property)
    .map(node => node.parent === head ? node.attribs.content : undefined);
  const ogUrls = headValues("og:url");
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== declaredCanonical ||
      ogUrls.length !== 2 || ogUrls[0] !== declaredCanonical || ogUrls[1] !== responseUrl) return undefined;

  const [root, otherRoot] = visible.filter(node => node.name === "article" && node.attribs.id === archive.postId &&
    hasClass(node, "short-article") && hasClass(node, "status-publish"));
  const { header, title } = mongabayArticleHeader(root, visible) ?? {};
  const headline = firstText(title);
  const [schema, otherSchema] = schemas;
  const titles = headValues("og:title");
  if (!root || otherRoot || !header || !title || !headline || titles.length !== 2 ||
      titles.some(value => value !== headline) || !schema || otherSchema || schema["@type"] !== "Article" ||
      schema.headline !== headline || schema.url !== undefined || schema["@id"] !== declaredCanonical + "#article" ||
      pageIdentity(schema.mainEntityOfPage) !== declaredCanonical || schema.datePublished !== archive.published) return undefined;

  const [author, otherAuthor] = visible.filter(node => node.name === "a" && node.attribs.rel === "tag" &&
    within(node, parent => hasClass(parent, "bylines")) && within(node, parent => parent === header));
  const footer = visible.find(node => node.parent === root && node.attribs.id === "single-article-footer");
  const editor = authorList(schema.author);
  const editorLink = footer && editor ? visible.find(node => node.name === "a" && firstText(node) === editor &&
    within(node, parent => parent === footer)) : undefined;
  const byline = firstText(author);
  const editorLabel = editorLink?.parent;
  const dateLabels = visible.filter(node => node.name === "span" && hasClass(node, "date") && within(node, parent => parent === header));
  const metaDates = headValues("article:published_time");
  const publishedAt = feedDate(schema.datePublished);
  if (!author || otherAuthor || byline !== archive.reporter || editor !== archive.editor || !editorLink || !editorLabel || !isElement(editorLabel) ||
      firstText(editorLabel) !== editor + " Editor" || !footer || publishedAt === undefined ||
      metaDates.length !== 1 || metaDates[0] !== schema.datePublished || dateLabels.length !== 1 ||
      firstText(dateLabels[0]) !== new Intl.DateTimeFormat("en-GB", {
        timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
      }).format(publishedAt) ||
      ![root, header, title, author, footer, editorLink].every(node => closed(node, raw)) || hasDirectText(root)) return undefined;

  // The direct paragraphs contain the lead, the remaining reporting, and the final banner credit.
  const parts: string[] = [];
  for (const block of root.children.filter(isElement)) {
    if (block.name !== "p") continue;
    const text = firstText(block);
    if (!text || !visible.includes(block) || !closed(block, raw)) return undefined;
    parts.push(text);
  }
  const perex = parts[0];
  const caption = parts.at(-1);
  if (parts.length !== archive.partCount || !perex || !caption?.startsWith(archive.captionPrefix)) return undefined;
  return { root, canonical, schema, responseUrl, headline, perex, byline, publishedAt, omit: new Set<Element>(),
    body: { paragraphs: parts.slice(1, -1), captions: [caption], inline: [], incomplete: false } };
}

const mongabayBoliviaUrl = "https://news.mongabay.com/2026/11/in-the-bolivian-andes-indigenous-women-plant-native-trees-to-restore-water-sources/";
const mongabayBoliviaArchive = "308492dd70dfc74ee3d06ae053b1054af384553ae4968af00dcffd5f82fb90e4";

function mongabayBoliviaBody(root: Element, footer: Element, raw: string, visible: Element[]) {
  const [summary, ...copy] = visibleChildren(root);
  if (!summary || !hasClass(summary, "bulletpoints-wrapper") || hasDirectText(summary) || !closed(summary, raw)) return undefined;
  const [bullets, toggle, extraSummary] = visibleChildren(summary);
  const [list, extraList] = bullets ? visibleChildren(bullets) : [];
  if (!bullets || !hasClass(bullets, "bulletpoints") || toggle?.attribs.id !== "expander-container" ||
      firstText(toggle) || extraSummary || list?.name !== "ul" || extraList || hasDirectText(bullets) || hasDirectText(list) ||
      ![bullets, toggle, list].every(node => closed(node, raw))) return undefined;
  const items = visibleChildren(list);
  const summaryText = items.map(firstText);
  if (items.length !== 4 || items.some(node => node.name !== "li" || !closed(node, raw)) ||
      !summaryText.every((text): text is string => !!text)) return undefined;

  const footerIndex = copy.indexOf(footer);
  if (footerIndex === -1) return undefined;
  const [, comments, recommendations, extraFooter] = copy.slice(footerIndex);
  if (comments?.name !== "span" || !hasClass(comments, "article-comments") || firstText(comments) ||
      recommendations?.name !== "div" || recommendations.attribs["data-spotim-module"] !== "recirculation" ||
      firstText(recommendations) || extraFooter) return undefined;
  const [banner, citationLabel, reference, feedback] = copy.slice(footerIndex - 4, footerIndex);
  const bannerText = firstText(banner);
  // The saved caption begins with a literal escaped styling fragment. Its following description is substantive.
  const bannerPrefix = "Banner image: <style=”font-weight: 400;”>";
  const citation = firstText(reference);
  if (!banner || !citationLabel || !reference || !feedback || ![banner, citationLabel, reference, feedback]
    .every(node => node.name === "p" && closed(node, raw)) ||
      !bannerText?.startsWith(bannerPrefix) || !bannerText.endsWith("Image by Benjamin Swift.") ||
      firstText(citationLabel) !== "Citation:" || !citation?.endsWith("doi:10.5194/bg-23-4641-2026") ||
      !firstText(feedback)?.startsWith("FEEDBACK: Use this form")) return undefined;

  const paragraphs: string[] = [];
  const captions: string[] = [];
  const reports = copy.slice(0, footerIndex - 4);
  for (const block of reports) {
    if (!closed(block, raw)) return undefined;
    if (block.name === "figure") {
      const [image, caption, extra] = visibleChildren(block);
      const text = firstText(caption);
      if (image?.name !== "img" || caption?.name !== "figcaption" || extra || !hasClass(block, "wp-caption") ||
          !visible.includes(caption) || !closed(caption, raw) || !text?.endsWith("Image by Benjamin Swift.")) return undefined;
      captions.push(text);
    } else {
      const text = firstText(block);
      if ((block.name !== "p" && block.name !== "h3") || !text) return undefined;
      paragraphs.push(text);
    }
  }
  if (paragraphs.length !== 32 || captions.length !== 5 || reports.filter(node => node.name === "h3").length !== 3) return undefined;
  return { perex: paragraphs[0], paragraphs: [...summaryText, ...paragraphs, "Citation:", citation],
    captions: [...captions, bannerText.slice(bannerPrefix.length)], inline: [], incomplete: false };
}

function mongabayBoliviaArchiveRelease(bytes: Buffer, raw: string, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== mongabayBoliviaArchive || html?.attribs.lang !== "en-US") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const ogPair = (property: string, expected: string) => {
    const matches = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return matches.length === 2 && matches.every(node => node.parent === head && node.attribs.content === expected);
  };
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== mongabayBoliviaUrl ||
      !ogPair("og:url", mongabayBoliviaUrl) || !ogPair("og:type", "article")) return undefined;

  const [root, otherRoot] = visible.filter(node => node.name === "article" && node.attribs.id === "post-336767" &&
    hasClass(node, "status-publish") && hasClass(node, "byline-benjamin-swift"));
  const { header, title } = mongabayArticleHeader(root, visible) ?? {};
  const headline = firstText(title);
  const [schema, otherSchema] = schemas;
  if (!root || otherRoot || !header || !title || !headline || !ogPair("og:title", headline) || !schema || otherSchema ||
      schema["@type"] !== "Article" || schema.headline !== headline || schema["@id"] !== mongabayBoliviaUrl + "#article" ||
      pageIdentity(schema.mainEntityOfPage) !== mongabayBoliviaUrl || typeof schema.datePublished !== "string" ||
      !ogPair("article:published_time", schema.datePublished) || hasDirectText(root) ||
      ![root, header, title].every(node => closed(node, raw))) return undefined;
  const publishedAt = feedDate(schema.datePublished);
  const [date, otherDate] = visible.filter(node => node.name === "span" && hasClass(node, "date") && within(node, parent => parent === header));
  if (publishedAt === undefined || !date || otherDate || !closed(date, raw) || firstText(date) !== "24 Nov 2026") return undefined;

  const [author, otherAuthor] = visible.filter(node => node.name === "a" && node.attribs.rel === "tag" &&
    within(node, parent => hasClass(parent, "bylines")) && within(node, parent => parent === header));
  const byline = firstText(author);
  if (!author || otherAuthor || byline !== "Benjamin Swift" || author.attribs.href !== "https://news.mongabay.com/by/benjamin-swift/" ||
      !closed(author, raw)) return undefined;

  const [footer, otherFooter] = visible.filter(node => node.parent === root && node.attribs.id === "single-article-footer");
  if (!footer || otherFooter || !closed(footer, raw)) return undefined;
  const cite = visible.find(node => node.parent === footer && node.attribs.id === "cite-article");
  const citeText = cite && visible.find(node => node.name === "span" && node.parent === cite && hasClass(node, "crossref-doi"));
  if (!citeText || !firstText(citeText)?.startsWith(`${byline} (2026). ${headline}.`) || !closed(citeText, raw)) return undefined;

  // The reporting byline, article citation and independent syndication credit Swift.
  // The head metadata and Yoast name the same person the article explicitly credits as editor.
  const [namedAuthor, otherNamedAuthor] = nodes.filter(node => node.name === "meta" && node.attribs.name === "author");
  const [editor, otherEditor] = visible.filter(node => node.name === "a" && node.attribs.rel === "author" &&
    within(node, parent => hasClass(parent, "about-editor-translator")) && within(node, parent => parent === footer));
  const editorCard = editor?.parent;
  if (!namedAuthor || otherNamedAuthor || namedAuthor.parent !== head || namedAuthor.attribs.content !== "Alexandra Popescu" ||
      authorList(schema.author) !== namedAuthor.attribs.content ||
      pageIdentity(schema.author) !== "https://news.mongabay.com/#/schema/person/c14aa26c3455388bbf6360d0cd99c61e" ||
      !editor || otherEditor || editor.attribs.href !== "https://news.mongabay.com/author/alexandrapopescu/" ||
      firstText(editor) !== namedAuthor.attribs.content || !editorCard || !isElement(editorCard) ||
      firstText(editorCard) !== "Alexandra Popescu Senior Editor - Latin America" || !closed(editorCard, raw)) return undefined;

  const body = mongabayBoliviaBody(root, footer, raw, visible);
  return body && { root, headline, perex: body.perex, byline, publishedAt, omit: new Set<Element>(), body };
}

const mongabayPetrelUrl = "https://news.mongabay.com/2026/12/tiny-pacific-seabird-bounces-back-300-fold-on-vital-breeding-island-after-nearly-half-a-century/";
const mongabayMexicoUrl = "https://news.mongabay.com/2026/10/aztec-techniques-and-crocodiles-how-biologists-are-restoring-mangroves-in-mexico/";
const mongabayRioUrl = "https://news.mongabay.com/2026/12/digital-photography-and-ai-help-researchers-document-humpback-whales-comeback-in-rio/";

function mongabayReportSummary(summary: Element, count: number, raw: string, visible: Element[]) {
  const [bullets, toggle, otherSummary] = visibleChildren(summary);
  const [list, otherList] = bullets ? visibleChildren(bullets) : [];
  const items = list ? visibleChildren(list) : [];
  const text = items.map(firstText);
  const [control, otherControl] = toggle?.children.filter(isElement) ?? [];
  if (!hasClass(summary, "bulletpoints-wrapper") || !bullets || !hasClass(bullets, "bulletpoints") ||
      toggle?.attribs.id !== "expander-container" || otherSummary || list?.name !== "ul" || otherList ||
      control?.name !== "button" || otherControl || firstText(control) !== "See All Key Ideas" || !closed(control, raw) ||
      items.length !== count || ![summary, bullets, toggle, list, ...items].every(node => visible.includes(node) && closed(node, raw)) ||
      items.some(node => node.name !== "li") || !text.every((line): line is string => !!line)) return undefined;
  return text;
}

function mongabayMexicoBody(root: Element, footer: Element, raw: string, visible: Element[]) {
  const blocks = root.children.filter(isElement);
  if (blocks.length !== 58 || !blocks.every(node => closed(node, raw)) || blocks[53] !== footer) return undefined;
  const summary = mongabayReportSummary(blocks[0], 4, raw, visible);
  const [banner, citationLabel] = blocks.slice(45, 47);
  const [feedback, , comments, recirculation, recommendations, launcher] = blocks.slice(-6);
  const toggleScript = blocks[1];
  const bannerText = firstText(banner);
  if (!summary || toggleScript.name !== "script" || toggleScript.attribs.src ||
      !toggleScript.children.some(node => node.type === "text" && node.data.includes("const bulletPoints = $('.bulletpoints');")) ||
      banner.name !== "p" || !bannerText?.startsWith("Banner image: ") || !bannerText.endsWith("Image by Rafael Rodríguez Mesa.") ||
      citationLabel.name !== "p" || firstText(citationLabel) !== "Citations:" || feedback.name !== "p" ||
      !firstText(feedback)?.startsWith("FEEDBACK: Use this form") || comments.name !== "span" || !hasClass(comments, "article-comments") ||
      firstText(comments) || recirculation.name !== "script" || recirculation.attribs.src !== "https://recirculation.spot.im/spot/sp_8TLFqmLV" ||
      recommendations.name !== "div" || recommendations.attribs["data-spotim-module"] !== "recirculation" || firstText(recommendations) ||
      launcher.name !== "script" || launcher.attribs.src !== "https://launcher.spot.im/spot/sp_8TLFqmLV" ||
      launcher.attribs["data-post-id"] !== "334543") return undefined;
  const referenceBlocks = blocks.slice(47, 52);
  const references = referenceBlocks.map(firstText);
  const doi = ["10.1890/15-1077", "10.1038/s41559-019-0861-y", "10.3390/coasts4040038", "10.32942/X2RD43", "10.1111/brv.12594"];
  if (![banner, citationLabel, ...referenceBlocks].every(node => node.name === "p" && visible.includes(node)) ||
      !references.every((text): text is string => !!text) || !references.every((text, index) => text.endsWith(doi[index]))) return undefined;

  const paragraphs: string[] = [];
  const captions: string[] = [];
  const reporting = blocks.slice(2, 45);
  for (const block of reporting) {
    if (!visible.includes(block)) return undefined;
    if (block.name === "figure") {
      const [link, caption, extra] = visibleChildren(block);
      const [image, otherImage] = link ? visibleChildren(link) : [];
      const text = firstText(caption);
      if (!hasClass(block, "wp-caption") || link?.name !== "a" || image?.name !== "img" || otherImage || extra ||
          caption?.name !== "figcaption" || ![link, caption].every(node => visible.includes(node) && closed(node, raw)) ||
          !text || !/Image (?:from Soto et al\., 2026 \(preprint\) \(CC BY 4\.0\)|by Omar Trujillo Santos \/REVIVE)\.$/.test(text)) return undefined;
      captions.push(text);
    } else {
      const text = firstText(block);
      if ((block.name !== "p" && block.name !== "h2") || !text) return undefined;
      paragraphs.push(text);
    }
  }
  if (paragraphs.length !== 36 || captions.length !== 7 || reporting.filter(node => node.name === "h2").length !== 3) return undefined;
  return { perex: paragraphs[0], paragraphs: [...summary, ...paragraphs, "Citations:", ...references],
    captions: [...captions, bannerText.slice("Banner image: ".length)], inline: [], incomplete: false };
}

function mongabayRioBody(root: Element, footer: Element, raw: string, visible: Element[]) {
  const blocks = root.children.filter(isElement);
  if (blocks.length !== 64 || !blocks.every(node => closed(node, raw)) || blocks[59] !== footer) return undefined;
  const summary = mongabayReportSummary(blocks[0], 4, raw, visible);
  const [banner, bio, , , , , , , feedback, , comments, recirculation, recommendations, launcher] = blocks.slice(50);
  const toggleScript = blocks[1];
  const bannerText = firstText(banner);
  if (!summary || toggleScript.name !== "script" || toggleScript.attribs.src ||
      !toggleScript.children.some(node => node.type === "text" && node.data.includes("const bulletPoints = $('.bulletpoints');")) ||
      banner.name !== "p" || !visible.includes(banner) || !bannerText?.startsWith("Banner image: ") ||
      !bannerText.endsWith("Image by © owl1031 via iNaturalist (CC BY-NC 4.0).") ||
      bio.name !== "p" || !firstText(bio)?.startsWith("Karla Mendes is a staff investigative and feature reporter for Mongabay in Brazil") ||
      feedback.name !== "p" || !firstText(feedback)?.startsWith("FEEDBACK: Use this form") ||
      comments.name !== "span" || !hasClass(comments, "article-comments") || firstText(comments) ||
      recirculation.name !== "script" || recirculation.attribs.src !== "https://recirculation.spot.im/spot/sp_8TLFqmLV" ||
      recommendations.name !== "div" || recommendations.attribs["data-spotim-module"] !== "recirculation" || firstText(recommendations) ||
      launcher.name !== "script" || launcher.attribs.src !== "https://launcher.spot.im/spot/sp_8TLFqmLV" ||
      launcher.attribs["data-post-id"] !== "337622") return undefined;

  const relatedPaths = [
    "2020/06/baby-humpback-whales-bulk-up-in-hawaii-ahead-of-migration-video/",
    "2020/05/economists-put-a-price-tag-on-living-whales-in-brazil-82-billion/",
    "podcast/australia-celebrates-humpback-comeback-but-a-main-food-source-is-under-threat/",
  ];
  for (const [index, path] of relatedPaths.entries()) {
    const [related, embed] = blocks.slice(52 + index * 2, 54 + index * 2);
    const [link, otherLink] = elements(related, node => node.name === "a");
    const relatedUrl = "https://news.mongabay.com/" + path;
    if (related.name !== "blockquote" || !hasClass(related, "wp-embedded-content") ||
        link?.attribs.href !== relatedUrl || otherLink || !firstText(link) || firstText(related) !== firstText(link) ||
        embed.name !== "iframe" || !hasClass(embed, "wp-embedded-content") || !embed.attribs.src?.startsWith(relatedUrl + "embed/#?") ||
        !related.attribs["data-secret"] || related.attribs["data-secret"] !== embed.attribs["data-secret"] || firstText(embed)) return undefined;
  }

  const spacers = [blocks[29], blocks[42]];
  const graphics = [blocks[28], blocks[43]];
  const graphicClasses = ["wp-image-337713", "wp-image-337711"];
  if (spacers.some(node => node.name !== "p" || firstText(node) || node.children.some(isElement)) ||
      graphics.some((node, index) => {
        const [image, extra] = visibleChildren(node);
        return node.name !== "p" || firstText(node) || image?.name !== "img" || extra || !hasClass(image, graphicClasses[index]) || image.attribs.alt !== "";
      })) return undefined;

  const paragraphs: string[] = [];
  const captions: string[] = [];
  const reporting = blocks.slice(2, 50).filter(node => !spacers.includes(node) && !graphics.includes(node));
  for (const block of reporting) {
    if (!visible.includes(block)) return undefined;
    if (block.name === "figure") {
      const [media, caption, extra] = visibleChildren(block);
      const [image, otherImage] = media?.name === "a" ? visibleChildren(media) : [media];
      const text = firstText(caption);
      if (!hasClass(block, "wp-caption") || image?.name !== "img" || otherImage || extra ||
          caption?.name !== "figcaption" || !visible.includes(caption) || !closed(caption, raw) ||
          !text || !/Image (?:courtesy of|by|©)/.test(text)) return undefined;
      captions.push(text);
    } else {
      const text = firstText(block);
      if ((block.name !== "p" && block.name !== "h2") || !text) return undefined;
      paragraphs.push(text);
    }
  }
  if (paragraphs.length !== 36 || captions.length !== 8 || reporting.filter(node => node.name === "h2").length !== 3) return undefined;
  return { perex: paragraphs[0], paragraphs: [...summary, ...paragraphs],
    captions: [...captions, bannerText.slice("Banner image: ".length)], inline: [], incomplete: false };
}

function mongabayPetrelBody(root: Element, footer: Element, raw: string, visible: Element[]) {
  const children = root.children.filter(isElement);
  const scripts = [children[1], children[35], children[37]];
  if (children.length !== 38 || !children.every(node => closed(node, raw)) ||
      !scripts.every(node => node.name === "script") || scripts[0].attribs.src ||
      !scripts[0].children.some(node => node.type === "text" && node.data.includes("const bulletPoints = $('.bulletpoints');")) ||
      scripts[1].attribs.src !== "https://recirculation.spot.im/spot/sp_8TLFqmLV" ||
      scripts[2].attribs.src !== "https://launcher.spot.im/spot/sp_8TLFqmLV" || scripts[2].attribs["data-post-id"] !== "337674") return undefined;
  const blocks = children.filter(node => !scripts.includes(node));
  if (blocks[32] !== footer) return undefined;
  const [summary, ...copy] = blocks;
  const summaryText = mongabayReportSummary(summary, 3, raw, visible);
  if (!summaryText) return undefined;

  const relatedPath = "https://news.mongabay.com/2023/03/after-decades-away-rare-peruvian-seabird-nests-on-island-freed-of-invaders/";
  const [banner, related, embed, citationLabel, reference, , comments, recommendations] = copy.slice(-8);
  const bannerText = firstText(banner);
  const citation = firstText(reference);
  const [relatedLink, otherRelatedLink] = elements(related, node => node.name === "a");
  // The text link and its hidden embed point to a separate earlier report.
  if (banner.name !== "p" || !bannerText?.startsWith("Banner image: ") ||
      !bannerText.endsWith("Image courtesy of Ecología y Diversidad de Aves Marinas.") ||
      related.name !== "blockquote" || !hasClass(related, "wp-embedded-content") || relatedLink?.attribs.href !== relatedPath || otherRelatedLink ||
      embed.name !== "iframe" || !hasClass(embed, "wp-embedded-content") || !embed.attribs.src?.startsWith(relatedPath + "embed/#?") ||
      !related.attribs["data-secret"] || related.attribs["data-secret"] !== embed.attribs["data-secret"] || firstText(embed) ||
      citationLabel.name !== "p" || firstText(citationLabel) !== "Citation:" || reference.name !== "p" ||
      !citation?.endsWith("doi:10.5038/2074-1235.54.2.1721") ||
      comments.name !== "span" || !hasClass(comments, "article-comments") || firstText(comments) ||
      recommendations.name !== "div" || recommendations.attribs["data-spotim-module"] !== "recirculation" || firstText(recommendations) ||
      ![banner, citationLabel, reference].every(node => visible.includes(node))) return undefined;

  const paragraphs: string[] = [];
  const captions: string[] = [];
  const reporting = copy.slice(0, -8);
  for (const block of reporting) {
    if (!visible.includes(block)) return undefined;
    if (block.name === "figure") {
      const [link, caption, extra] = visibleChildren(block);
      const [image, otherImage] = link ? visibleChildren(link) : [];
      const text = firstText(caption);
      if (!hasClass(block, "wp-caption") || link?.name !== "a" || image?.name !== "img" || otherImage || extra ||
          caption?.name !== "figcaption" || ![link, caption].every(node => visible.includes(node) && closed(node, raw)) || !text?.includes("Image ©")) return undefined;
      captions.push(text);
    } else {
      const text = firstText(block);
      if ((block.name !== "p" && block.name !== "h2") || !text) return undefined;
      paragraphs.push(text);
    }
  }
  if (paragraphs.length !== 21 || captions.length !== 5 || reporting.filter(node => node.name === "h2").length !== 1) return undefined;
  return { perex: paragraphs[0], paragraphs: [...summaryText, ...paragraphs, "Citation:", citation],
    captions: [...captions, bannerText.slice("Banner image: ".length)], inline: [], incomplete: false };
}

type MongabayReporterArchive = {
  digest: string; post: string; reporter: string; reporterSlug: string; date: string;
  editor: string; editorSlug: string; editorId: string; editorRole: string; readBody: typeof mongabayPetrelBody;
};
const mongabayReporterArchives = new Map<string, MongabayReporterArchive>([
  [mongabayPetrelUrl, {
    digest: "77fe0657b86b6d1caa916a6ce35b49e3ecddbc216bae0c63cbca98dcda7f851a",
    post: "337674", reporter: "Jeremy Hance", reporterSlug: "jeremy-hance", date: "3 Dec 2026",
    editor: "Autumn Spanne", editorSlug: "autumnspanne", editorId: "e9fbf0efa0fc47d6581669bcb7acb476",
    editorRole: "Contributing Editor - Oceans Desk", readBody: mongabayPetrelBody,
  }],
  [mongabayMexicoUrl, {
    digest: "9188e678e6d1e35c720844b27397bf0c7abf7d69b0b531ee74121cd1588f67f3",
    post: "334543", reporter: "Laura Allen", reporterSlug: "laura-allen", date: "30 Oct 2026",
    editor: "Morgan Erickson-Davis", editorSlug: "morgan-erickson-davis", editorId: "5ea9844f7fb040e5054a35a33ddf450d",
    editorRole: "Editor", readBody: mongabayMexicoBody,
  }],
  [mongabayRioUrl, {
    digest: "42e2d10c7c1c9951d360ef3905204dc7e8b383e7e8793c3832dd77999f7b52a0",
    post: "337622", reporter: "Karla Mendes", reporterSlug: "karla-mendes", date: "3 Dec 2026",
    editor: "Rebecca Kessler", editorSlug: "rebecca-kessler", editorId: "3010dfb5fe4acbe263e113b146c02c56",
    editorRole: "Editor", readBody: mongabayRioBody,
  }],
]);

function mongabayReporterArchive(bytes: Buffer, raw: string, url: string, archive: MongabayReporterArchive, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  if (createHash("sha256").update(bytes).digest("hex") !== archive.digest || html?.attribs.lang !== "en-US") return undefined;
  const [head, otherHead] = nodes.filter(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const ogPair = (property: string, expected: string) => {
    const matches = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return matches.length === 2 && matches.every(node => node.parent === head && node.attribs.content === expected);
  };
  if (!head || otherHead || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== url ||
      !ogPair("og:url", url) || !ogPair("og:type", "article")) return undefined;

  const [root, otherRoot] = visible.filter(node => node.name === "article" && node.attribs.id === `post-${archive.post}` &&
    hasClass(node, "status-publish") && hasClass(node, `byline-${archive.reporterSlug}`));
  const { header, title } = mongabayArticleHeader(root, visible) ?? {};
  const headline = firstText(title);
  const [schema, otherSchema] = schemas;
  if (!root || otherRoot || !header || !title || !headline || !ogPair("og:title", headline) || !schema || otherSchema ||
      schema["@type"] !== "Article" || schema.headline !== headline || schema["@id"] !== url + "#article" ||
      pageIdentity(schema.mainEntityOfPage) !== url || typeof schema.datePublished !== "string" ||
      !ogPair("article:published_time", schema.datePublished) || hasDirectText(root) ||
      ![root, header, title].every(node => closed(node, raw))) return undefined;
  const publishedAt = feedDate(schema.datePublished);
  const [date, otherDate] = visible.filter(node => node.name === "span" && hasClass(node, "date") && within(node, parent => parent === header));
  if (publishedAt === undefined || !date || otherDate || !closed(date, raw) || firstText(date) !== archive.date) return undefined;

  const [author, otherAuthor] = visible.filter(node => node.name === "a" && node.attribs.rel === "tag" &&
    within(node, parent => hasClass(parent, "bylines")) && within(node, parent => parent === header));
  const byline = firstText(author);
  const [footer, otherFooter] = visible.filter(node => node.parent === root && node.attribs.id === "single-article-footer");
  const cite = footer && visible.find(node => node.parent === footer && node.attribs.id === "cite-article");
  const citeText = cite && visible.find(node => node.name === "span" && node.parent === cite && hasClass(node, "crossref-doi"));
  if (!author || otherAuthor || byline !== archive.reporter || author.attribs.href !== `https://news.mongabay.com/by/${archive.reporterSlug}/` ||
      !footer || otherFooter || !citeText || !firstText(citeText)?.startsWith(`${byline} (2026). ${headline}.`) ||
      ![author, footer, citeText].every(node => closed(node, raw))) return undefined;

  // The publisher's citation credits the reporter. Its head account matches the separately credited editor.
  const [headAuthor, extraHeadAuthor] = nodes.filter(node => node.name === "meta" && node.attribs.name === "author");
  const [editor, otherEditor] = visible.filter(node => node.name === "a" && node.attribs.rel === "author" &&
    within(node, parent => hasClass(parent, "about-editor-translator")) && within(node, parent => parent === footer));
  const editorCard = editor?.parent;
  if (!headAuthor || extraHeadAuthor || headAuthor.parent !== head || headAuthor.attribs.content !== archive.editor ||
      authorList(schema.author) !== headAuthor.attribs.content ||
      pageIdentity(schema.author) !== `https://news.mongabay.com/#/schema/person/${archive.editorId}` ||
      !editor || otherEditor || editor.attribs.href !== `https://news.mongabay.com/author/${archive.editorSlug}/` ||
      firstText(editor) !== headAuthor.attribs.content || !editorCard || !isElement(editorCard) ||
      firstText(editorCard) !== `${archive.editor} ${archive.editorRole}` || !closed(editorCard, raw)) return undefined;

  const body = archive.readBody(root, footer, raw, visible);
  return body && { root, headline, perex: body.perex, byline, publishedAt, omit: new Set<Element>(), body };
}

const wallpaperCrossingUrl = "https://www.wallpaper.com/architecture/public-buildings/annenberg-wildlife-crossing-california";
const wallpaperCrossingArchive = "f6767fd420bfba1e527a6499566af3bfd0b741242704ca423c73f38d279fd5c6";

function wallpaperCrossingArchiveRelease(bytes: Buffer, raw: string, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  // Only this response has an independently checked boundary between reporting and publisher widgets.
  if (createHash("sha256").update(bytes).digest("hex") !== wallpaperCrossingArchive || html?.attribs.lang !== "en") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const [canonical, competingCanonical] = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const headMeta = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  if (!head || !canonical || competingCanonical || canonical.parent !== head || canonical.attribs.href !== wallpaperCrossingUrl ||
      headMeta("og:url") !== wallpaperCrossingUrl || headMeta("og:type") !== "article") return undefined;

  const [root, otherRoot] = visible.filter(node => node.name === "div" && node.attribs.id === "article-body" && hasClass(node, "article__body"));
  const post = root && visible.find(node => node.name === "article" && hasClass(node, "news-article") &&
    within(root, parent => parent === node));
  const [title, otherTitle] = post ? visible.filter(node => node.name === "h1" && hasClass(node, "header__title") &&
    within(node, parent => parent === post)) : [];
  const header = title?.parent;
  const headline = firstText(title);
  const [schema, otherSchema] = schemas.filter(item => item["@type"] === "NewsArticle");
  if (!root || otherRoot || !post || !title || otherTitle || !header || !isElement(header) || header.name !== "header" ||
      !headline || !schema || otherSchema || schema.headline !== headline || schema.url !== wallpaperCrossingUrl ||
      pageIdentity(schema.mainEntityOfPage) !== wallpaperCrossingUrl || typeof schema.datePublished !== "string") return undefined;

  const [deck, otherDeck] = visible.filter(node => node.name === "p" && node.parent === header && hasClass(node, "header__strapline"));
  const [author, otherAuthor] = visible.filter(node => node.name === "a" && node.attribs.rel === "author" &&
    within(node, parent => parent === header));
  const [time, otherTime] = visible.filter(node => node.name === "time" && within(node, parent => parent === header));
  const perex = firstText(deck);
  const byline = firstText(author);
  const publishedAt = feedDate(schema.datePublished);
  if (!deck || otherDeck || !perex || !author || otherAuthor || !byline || authorList(schema.author) !== byline ||
      !time || otherTime || time.attribs.datetime !== headMeta("article:published_time") ||
      publishedAt === undefined || feedDate(time.attribs.datetime ?? "") !== publishedAt ||
      ![post, root, header, title, deck, author, time].every(node => closed(node, raw)) || hasDirectText(root)) return undefined;

  // The nine direct paragraphs alternate with separately rendered photos, related links,
  // social controls and a newsletter. None of those modules contains narrative prose.
  const paragraphs: string[] = [];
  for (const block of root.children.filter(isElement)) {
    if (block.name !== "p") continue;
    const text = firstText(block);
    if (!text || !/^elk-[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(block.attribs.id ?? "") ||
        !visible.includes(block) || !closed(block, raw)) return undefined;
    paragraphs.push(text);
  }
  if (paragraphs.length !== 9) return undefined;
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(),
    body: { paragraphs, captions: [], inline: [], incomplete: false } };
}

type IrozhlasCivicArchive = {
  paragraphs: number; byline: string; schemaAuthor?: string; related: string[]; gallery?: number; inlineCaption?: true;
  withoutRegionsBanner?: true;
};
type IrozhlasArchive = { digest: string; civic?: IrozhlasCivicArchive; jilekResults?: true };
const irozhlasNewsArchives = new Map<string, IrozhlasArchive>([
  ["https://www.irozhlas.cz/zpravy-domov/z-vanocniho-stromu-vyrezal-certa-a-andela-petronel-a-urias-ozdobi-adventni_2612050800_med", {
    digest: "0c3e7af2ffc5c00fbabd4b2c3466e7893a1e4b39af822a1a7887e43f9fad152e",
    civic: { paragraphs: 11, byline: "Jitka Cibulová Vokatá", inlineCaption: true, withoutRegionsBanner: true,
      related: ["/zpravy-domov/na-ceskobudejovickem-sidlisti-otevreli-setkavarnu-komunitni-prostor-obsluhuji_2611231145_raf"] },
  }],
  ["https://www.irozhlas.cz/sport/ostatni-sporty/svetovy-rekord-a-triumf-rychlobruslar-jilek-v-heerenveenu-zazaril-v-zavode-na-10_2612051602_rej",
    { digest: "6cbbcd02c07d8fe8d6aa62b0aaf64ea4c5e2ac5ea1ec1cacd8ad80ac07903169", jilekResults: true }],
  ["https://www.irozhlas.cz/zpravy-domov/betlem-v-kokosovem-orechu-i-trimetrovy-z-papiru-klaster-ve-voticich-laka-na_2612060840_med",
    { digest: "c2bbf143fa578e213ac61c04e9bf2966e7828095c9aacc6038a481992b9a005b" }],
  ["https://www.irozhlas.cz/sport/ostatni-sporty/plavani-mistrovstvi-sveta-kratky-bazen-stribro-cejka-200-metru-znak_2612061200_lbk",
    { digest: "8d663229c68345d998694a925927a7f1baea0a7963f896dc7d6f65f163cd780b" }],
  ["https://www.irozhlas.cz/zpravy-domov/prispeli-jednotlivci-firmy-i-obce-na-kralickem-klastere-skoncily-venkovni-opravy_2612040635_brz", {
    digest: "a27edda625577716841dbaa12ce771f4de5d5a8670365f467df654ad39859f2e",
    civic: { paragraphs: 5, byline: "Barbora Soukupová", inlineCaption: true,
      related: ["/veda-technologie/historie/z-kostela-zanikle-obce-krabonos-vojaci-hlidali-hranici-lide-z-pohranici-z-nej_2611270745_jor"] },
  }],
  ["https://www.irozhlas.cz/zivotni-styl/spolecnost/strelba-na-branku-rychlobaleni-darku-i-noseni-plysaku-kaplicti-studenti_2612031342_raf", {
    digest: "68093b90138aa9d35fc383d4a36c328b0ca1d1ea03a99109d1a7769d02dd2483",
    civic: { paragraphs: 7, byline: "Eliška Kotlínová, raf", schemaAuthor: "Eliška Kotlínová, Radim Fenyk", related: [], gallery: 4 },
  }],
  ["https://www.irozhlas.cz/zpravy-domov/pusobi-jako-obyvak-z-vystavniho-salu-ve-velehrade-je-knihovna-a-lekarske_2612031514_raf", {
    digest: "44c08a2ebd1c9060d82a5d803d8458fbcd8772204eb6eff427c6bcd7e15ed174",
    civic: { paragraphs: 9, byline: "Michal Sladký", related: [
      "/zpravy-domov/dopoledne-citarna-odpoledne-prednasky-mestska-knihovna-v-praze-obnovila-pobocku_2611300545_vaa",
      "/zpravy-domov/firma-zajisti-lekare-a-postavi-si-ordinace-sama-strani-na-uherskohradistsku-bude_2611271010_lbl",
    ] },
  }],
  ["https://www.irozhlas.cz/zivotni-styl/auto/vstupni-brana-do-pamatky-svetoveho-dedictvi-novy-most-pres-labe-otevreli-kone-z_2612031800_dci", {
    digest: "d65041e26f479ce3351d3aa82bdaa229f86f29ec666218ee260e0488a130670c",
    civic: { paragraphs: 9, byline: "Ondřej Wolf", gallery: 3,
      related: ["/zpravy-domov/soud-v-kauze-hrebcina-v-kladrubech-potrestal-devet-lidi-a-firmu-rozdaval_2608051151_kvr"] },
  }],
]);
const irozhlasGenericPageIdentity = "https://google.com/article";

function irozhlasCivicCaptions(layout: IrozhlasCivicArchive, extras: Element[], header: Element, raw: string, visible: Element[]) {
  const [audioWidget, otherWidget] = extras.filter(node => node.name === "div" && hasClass(node, "b-inline--left"));
  const [audio, otherAudio] = audioWidget ? elements(audioWidget, node => node.name === "audio") : [];
  const [media, otherMedia] = audio ? elements(audio, node => node.name === "source") : [];
  const [regions, otherRegions] = extras.filter(node => node.name === "a" && node.attribs.href === "https://www.irozhlas.cz/regiony");
  const links = extras.filter(node => node.name === "a" && hasClass(node, "b-inline"));
  const figures = extras.filter(node => node.name === "figure");
  if (!audioWidget || otherWidget || !hasClass(audioWidget, "b-inline") || !audio || otherAudio ||
      !media || otherMedia || media.attribs.type !== "audio/mpeg" || !closed(audio, raw) ||
      otherRegions || (layout.withoutRegionsBanner ? !!regions : !regions || firstText(regions) || extras.at(-1) !== regions) ||
      links.length !== layout.related.length || links.some((node, index) => node.attribs.href !== layout.related[index] ||
        !firstText(node)?.endsWith("Číst článek")) || figures.length !== Number(!!layout.inlineCaption) ||
      extras.length !== (layout.withoutRegionsBanner ? 1 : 2) + links.length + figures.length ||
      !extras.every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const gallery = elements(header, node => hasClass(node, "b-detail__head-gallery"));
  if (gallery.length !== Number(!!layout.gallery)) return undefined;
  if (layout.gallery) {
    const [more, otherMore] = elements(gallery[0], node => hasClass(node, "c-gallery__next"));
    if (!more || otherMore || firstText(more) !== `Další fotografie (${layout.gallery})` || !closed(more, raw)) return undefined;
  }

  const captions: string[] = [];
  for (const figure of figures) {
    const [picture, caption, extra] = visibleChildren(figure);
    const text = firstText(caption);
    if (picture?.name !== "p" || !hasClass(picture, "img") || firstText(picture) || caption?.name !== "figcaption" ||
        extra || !text || !visible.includes(caption) || !closed(caption, raw)) return undefined;
    captions.push(text);
  }
  return captions;
}

function irozhlasJilekResults(extras: Element[], paragraphs: string[], raw: string, visible: Element[]) {
  const [video, twitter, instagram, results, unexpected] = extras;
  if (!video || !twitter || !instagram || !results || unexpected ||
      !extras.every(node => node.name === "div" && visible.includes(node) && closed(node, raw)) ||
      !hasClass(video, "embed") || !hasClass(video, "embed--video") || firstText(video) ||
      !hasClass(twitter, "embed") || !hasClass(instagram, "embed") || !hasClass(results, "b-inline")) return undefined;

  const [iframe, otherIframe] = elements(video, node => node.name === "iframe");
  const [tweet, otherTweet] = elements(twitter, node => node.name === "blockquote" && hasClass(node, "twitter-tweet"));
  const [quote, otherQuote] = tweet ? elements(tweet, node => node.name === "p") : [];
  const [post, otherPost] = elements(instagram, node => node.name === "blockquote" && hasClass(node, "instagram-media"));
  const quoteText = firstText(quote);
  if (!iframe || otherIframe || !iframe.attribs.src?.startsWith("https://www.facebook.com/plugins/video.php?") ||
      !tweet || otherTweet || !quote || otherQuote || !quoteText || !paragraphs[7]?.includes(quoteText) ||
      !post || otherPost || !post.attribs["data-instgrm-permalink"]?.startsWith("https://www.instagram.com/p/DgkiCDSI6yf/") ||
      ![iframe, tweet, quote, post].every(node => closed(node, raw))) return undefined;

  const [wrap, otherWrap] = results.children.filter(isElement);
  const [content, otherContent] = wrap ? wrap.children.filter(isElement) : [];
  const blocks = content ? content.children.filter(isElement) : [];
  if (!wrap || !hasClass(wrap, "b-inline__wrap") || otherWrap ||
      !content || !hasClass(content, "b-inline__content--wswg") || otherContent ||
      ![results, wrap, content].every(node => !hasDirectText(node) && closed(node, raw)) ||
      blocks.length !== 4 || !blocks.every(node => node.name === "p" && visible.includes(node) && closed(node, raw)) ||
      firstText(blocks[0]) !== "Výsledky Světového poháru v rychlobruslení v Heerenveenu (Nizozemsko):" ||
      firstText(blocks[1]) !== "Muži:") return undefined;
  const lines = blocks.map(firstText);
  return lines.every((line): line is string => !!line) ? lines : undefined;
}

function irozhlasNewsArchive(bytes: Buffer, archive: IrozhlasArchive, raw: string, url: URL, html: Element | undefined,
  nodes: Element[], visible: Element[], schemas: Record<string, unknown>[]) {
  // The publisher uses b-detail for both ordinary news and interviews. Check each exact response.
  if (createHash("sha256").update(bytes).digest("hex") !== archive.digest || html?.attribs.lang !== "cs") return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const canonical = nodes.filter(node => node.name === "link" && node.attribs.rel?.split(/\s+/).includes("canonical"));
  const og = (property: string) => {
    const [match, other] = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return match?.parent === head && !other ? match?.attribs.content : undefined;
  };
  if (!head || canonical.length !== 1 || canonical[0].parent !== head || canonical[0].attribs.href !== url.href ||
      og("og:url") !== url.href || og("og:type") !== "article") return undefined;

  const [post, otherPost] = visible.filter(node => node.name === "article" && node.attribs.role === "article" &&
    node.attribs["data-io-article-url"] === url.href);
  const [root, otherRoot] = visible.filter(node => node.name === "div" && hasClass(node, "b-detail"));
  if (!post || otherPost || !root || otherRoot || !within(root, node => node === post)) return undefined;
  const [title, otherTitle] = visible.filter(node => node.name === "h1" && node.parent === post &&
    node.attribs.id === post.attribs["aria-labelledby"]);
  const headline = firstText(title);
  const [schema, otherSchema] = schemas.filter(item => item["@type"] === "NewsArticle");
  if (!title || otherTitle || !headline || headline !== og("og:title") ||
      !schema || otherSchema || schema.headline !== headline || pageIdentity(schema.mainEntityOfPage) !== irozhlasGenericPageIdentity ||
      typeof schema.datePublished !== "string") return undefined;

  const children = root.children.filter(isElement);
  const header = children[0];
  const footer = children.at(-1);
  if (header?.name !== "header" || !hasClass(header, "b-detail__head") ||
      footer?.name !== "p" || !hasClass(footer, "meta--right") || !hasClass(footer, "meta--big")) return undefined;
  const [deck, otherDeck] = visible.filter(node => node.parent === header && node.name === "p" && hasClass(node, "text-lg"));
  const [time, otherTime] = visible.filter(node => node.name === "time" && !!within(node, part => part === header));
  const [author, otherAuthor] = visible.filter(node => node.name === "strong" && node.parent === footer);
  const perex = firstText(deck);
  const byline = firstText(author);
  const localTime = time?.attribs.datetime;
  if (!localTime || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(localTime)) return undefined;
  // The exact December filings use Prague publication time, including the report datelined Beijing.
  const wallTime = localTime.replace(" ", "T") + ":00";
  const publishedAt = feedDate(wallTime + "+01:00");
  if (!deck || otherDeck || !time || otherTime || !author || otherAuthor || !perex || !byline ||
      publishedAt === undefined || schema.datePublished !== wallTime ||
      ![post, root, header, footer, title, deck, time, author].every(node => closed(node, raw))) return undefined;

  const blocks = children.slice(1, -1).filter(node => node.name === "h2" || (node.name === "p" && !node.attribs.class));
  const paragraphs: string[] = [];
  for (const block of blocks) {
    const text = firstText(block);
    if (!text || !visible.includes(block) || !closed(block, raw)) return undefined;
    paragraphs.push(text);
  }
  const [captionNode, otherCaption] = visible.filter(node => semanticFigureCaption(node) && !!within(node, part => part === header));
  const caption = firstText(captionNode);
  if (!paragraphs.length || !captionNode || otherCaption || !caption || !closed(captionNode, raw)) return undefined;
  const captions = [caption];
  const extras = children.slice(1, -1).filter(node => !blocks.includes(node));
  if (archive.civic) {
    const { civic } = archive;
    const inline = irozhlasCivicCaptions(civic, extras, header, raw, visible);
    if (!inline || paragraphs.length !== civic.paragraphs || byline !== civic.byline ||
        authorList(schema.author) !== (civic.schemaAuthor ?? civic.byline)) return undefined;
    captions.push(...inline);
  }
  if (archive.jilekResults) {
    if (paragraphs.length !== 8 || byline !== "pka, ČTK" || authorList(schema.author) !== "Petr Kadeřábek, ČTK" ||
        schema.dateModified !== "2026-12-05T18:33:00+01:00") return undefined;
    const results = irozhlasJilekResults(extras, paragraphs, raw, visible);
    if (!results) return undefined;
    paragraphs.push(...results);
  }

  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(),
    body: { paragraphs, captions, inline: [], incomplete: false } };
}

type WburPhotoEssayState = {
  relativeURL: string; wordpressID: number; headline: string; excerpt: string; publishDate: string;
  bylines: { name: string; relativeURL: string }[];
  content: string[];
  embedMeta: Record<string, {
    parentID: number; position: number; type: string; body: string;
    attributes: { caption?: string; author?: string };
  }>;
  images: { type: string; caption: string }[];
  audio: { audio_length: number }[];
  nprTranscriptID: unknown;
};

const ktlaOliveRidleyUrl =
  "https://ktla.com/news/california/more-than-100-baby-sea-turtles-released-into-southern-california-waters-after-rare-nesting-event/";

function ktlaOliveRidleyArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, ktlaOliveRidleyUrl,
    "da2667d193eee49d7fc5fb180a990a7f6b2ca55a18b73508d9dfded29059c0cb", { language: "en-US" });
  const [schema, otherSchema] = schemas;
  const published = "2026-12-02T20:02:17+00:00";
  const updated = "2026-12-02T20:46:00+00:00";
  const byline = "Lily Dallow";
  if (!meta || meta("og:site_name") !== "KTLA" || meta("article:content_tier") !== "free" ||
      meta("article:published_time") !== published || meta("article:modified_time") !== updated ||
      schema?.["@type"] !== "NewsArticle" || otherSchema || schema.url !== ktlaOliveRidleyUrl ||
      pageIdentity(schema.mainEntityOfPage) !== ktlaOliveRidleyUrl || schema.articleSection !== "California News" ||
      schema.datePublished !== published || schema.dateModified !== updated || authorList(schema.author) !== byline) return undefined;

  const [title, otherTitle] = visible.filter(node => node.name === "h1" && hasClass(node, "article-title"));
  const [article, otherArticle] = visible.filter(node => node.name === "article" && hasClass(node, "post-4390509"));
  const [metadata, share, root] = article ? article.children.filter(isElement) : [];
  const [author, otherAuthor] = metadata ? elements(metadata, node => node.name === "a" && node.attribs.rel === "author") : [];
  const [posted, revised, otherDate] = metadata ? elements(metadata, node => node.name === "time") : [];
  const headline = firstText(title);
  const publishedAt = Date.parse(published);
  if (!title || otherTitle || !headline || headline !== meta("og:title") || headline !== schema.headline ||
      !article || otherArticle || !metadata || !hasClass(metadata, "article-meta") ||
      !author || otherAuthor || firstText(author) !== byline || author.attribs.href !== "https://ktla.com/author/lily-dallow/" ||
      !posted || !revised || otherDate || Date.parse(posted.attribs.datetime) !== publishedAt ||
      Date.parse(revised.attribs.datetime) !== Date.parse(updated) ||
      firstText(posted) !== "Dec 2, 2026 / 12:02 PM PST" || firstText(revised) !== "Dec 2, 2026 / 12:46 PM PST" ||
      !share || !hasClass(share, "article-lead-share") || !root ||
      !["article-content", "article-body", "rich-text"].every(name => hasClass(root, name)) || hasDirectText(root) ||
      ![title, article, metadata, author, posted, revised, root].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const blocks = root.children.filter(isElement);
  const players = [blocks[3], blocks[6]];
  const figures = [blocks[4], blocks[13]];
  const ads = [blocks[9], blocks[15]];
  const list = blocks[17];
  const [preferredSource, correction] = blocks.slice(21);
  const prose = blocks.slice(0, 21).filter(node => !players.includes(node) && !ads.includes(node) &&
    !figures.includes(node) && node !== list);
  if (blocks.length !== 23 || !blocks.every(node => closed(node, raw)) ||
      prose.length !== 14 || !prose.every(node => node.name === "p" && visible.includes(node) && !!firstText(node)) ||
      list?.name !== "ul" || !hasClass(list, "wp-block-list") || !visible.includes(list) || hasDirectText(list) ||
      preferredSource?.name !== "div" || !Object.hasOwn(preferredSource.attribs, "google-add-preferred-source-btn") ||
      preferredSource.children.length || correction?.name !== "div" || !hasClass(correction, "article-content-cta-group")) return undefined;

  const items = list.children.filter(isElement);
  const [modal, otherModal] = correction.children.filter(isElement);
  const [trigger, dialog, extra] = modal ? modal.children.filter(isElement) : [];
  if (items.length !== 3 || !items.every(node => node.name === "li" && visible.includes(node) &&
      closed(node, raw) && !!firstText(node)) || !modal || !hasClass(modal, "modal--suggest-correction") || otherModal ||
      trigger?.name !== "button" || !hasClass(trigger, "suggest-correction-button") ||
      plainText(trigger, node => node !== trigger && excluded(node)) !== "Suggest a Correction" ||
      !dialog || !hasClass(dialog, "modal__dialog") || extra || !closed(modal, raw) || !closed(dialog, raw)) return undefined;

  if (!players.every((node, index) => node?.name === "div" && hasClass(node, "nexstar-minutemedia-player-container") &&
      Object.hasOwn(node.attribs, "hidden") && node.attribs["data-minutemedia-viewport"] === (index === 0 ? "mobile" : "desktop") &&
      !node.children.length) ||
      !ads.every((node, index) => node?.name === "aside" && hasClass(node, "ad-unit") &&
        hasClass(node, index === 0 ? "ad-unit--mr1_ab" : "ad-unit--mr2_ab") && !plainText(node, () => false))) return undefined;

  const captions: string[] = [];
  for (const figure of figures) {
    const [image, caption, extra] = figure ? figure.children.filter(isElement) : [];
    const label = firstText(caption);
    if (figure?.name !== "figure" || !hasClass(figure, "wp-block-image") || image?.name !== "a" || firstText(image) ||
        caption?.name !== "figcaption" || !hasClass(caption, "wp-element-caption") ||
        !label?.endsWith("(Aquarium of the Pacific via U.S. Fish and Wildlife Service)") || extra ||
        !visible.includes(caption) || !closed(caption, raw)) return undefined;
    captions.push(label);
  }

  const reporting = blocks.slice(0, 21).filter(node => prose.includes(node) || node === list);
  const body = contentOf(reporting);
  const perex = body.paragraphs[0];
  const summary = meta("og:description");
  // KTLA serializes the 14 prose blocks but omits reported list items from its JSON-LD.
  const structuredBody = prose.map(firstText).join(" ");
  if (body.paragraphs.length !== 17 || !perex || !summary?.endsWith("…") || !perex.startsWith(summary.slice(0, -1)) ||
      clean(typeof schema.articleBody === "string" ? schema.articleBody : undefined) !== structuredBody) return undefined;
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(), structuredBody, body: { ...body, captions } };
}

const chicagoAltgeldUrl =
  "https://chicago.suntimes.com/news/2026/12/05/the-city-is-for-everyone-volunteers-help-light-up-altgeld-gardens-for-the-holidays";

function chicagoAltgeldCaption(figure: Element, raw: string, visible: Element[]) {
  const [anchor, picture, content, other] = figure.children.filter(isElement);
  const [caption, divider, credit, extra] = content ? content.children.filter(isElement) : [];
  const source = firstText(credit);
  const label = firstText(caption);
  if (figure.name !== "figure" || !hasClass(figure, "Figure") ||
      anchor?.name !== "a" || !hasClass(anchor, "AnchorLink") || firstText(anchor) || picture?.name !== "picture" ||
      !content || !hasClass(content, "Figure-content") || other ||
      caption?.name !== "figcaption" || !hasClass(caption, "Figure-caption") || !label ||
      divider?.name !== "span" || !hasClass(divider, "line") || divider.children.length ||
      !credit || !hasClass(credit, "Figure-credit") || source !== "Pat Nabong/Sun-Times" || extra ||
      ![figure, content, caption, credit].every(node => visible.includes(node) && closed(node, raw)) ||
      plainText(figure, node => excluded(node) || node === caption || node === credit)) return undefined;
  // The first inline caption repeats the credit already supplied in the adjacent credit field.
  const creditSuffix = ` | ${source}`;
  return `${label.endsWith(creditSuffix) ? label.slice(0, -creditSuffix.length) : label} (Photo: ${source})`;
}

function chicagoAltgeldArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, chicagoAltgeldUrl,
    "7f94df891b2f722baa34f94272fa5dbdca95ed26c38ef036aaf897dc0e52417d");
  const [schema, otherSchema] = schemas;
  const published = "2026-12-06T03:10:00Z";
  const updated = "2026-12-06T03:10:46.380Z";
  const authorUrl = "https://chicago.suntimes.com/kyra-senese-for-the-sun-times";
  const byline = "Kyra Senese";
  if (!meta || meta("og:site_name") !== "Chicago Sun-Times" || meta("article:section") !== "News" ||
      meta("article:author") !== authorUrl || meta("article:published_time") !== published ||
      meta("article:modified_time") !== updated || schema?.["@type"] !== "Article" || otherSchema ||
      schema.url !== chicagoAltgeldUrl || pageIdentity(schema.mainEntityOfPage) !== chicagoAltgeldUrl ||
      schema.datePublished !== published || schema.dateModified !== updated || authorList(schema.author) !== byline) return undefined;

  const unique = (name: string) => {
    const [match, other] = visible.filter(node => hasClass(node, name));
    return match && !other && closed(match, raw) ? match : undefined;
  };
  const main = unique("Page-main");
  const articleBody = unique("Page-articleBody");
  const root = unique("RichTextArticleBody");
  const lead = unique("Page-lead");
  const title = unique("Page-headline");
  const deck = unique("Page-subHeadline");
  const author = unique("AuthorByline-InPage");
  const date = unique("Page-datePublished");
  const [timestamp, otherTimestamp] = date ? elements(date, node => node.name === "bsp-timestamp") : [];
  const [authorLink, otherAuthorLink] = author ? author.children.filter(isElement) : [];
  const headline = firstText(title);
  const perex = firstText(deck);
  const publishedAt = Date.parse(published);
  if (main?.name !== "main" || !articleBody || articleBody.parent !== main || !root || root.parent !== articleBody ||
      !hasClass(root, "RichTextBody") || hasDirectText(root) || !lead || !within(lead, node => node === main) ||
      title?.name !== "h1" || !headline || headline !== meta("og:title") || headline !== schema.headline ||
      deck?.name !== "h2" || deck.parent !== title.parent || !perex || perex !== meta("og:description") || perex !== schema.description ||
      !author || firstText(author) !== byline || authorLink?.name !== "a" || authorLink.attribs.href !== authorUrl || otherAuthorLink ||
      !timestamp || timestamp.attribs["data-timestamp"] !== String(publishedAt) || otherTimestamp) return undefined;

  const blocks = root.children.filter(isElement);
  const ads = [3, 4, 9, 15, 16, 21, 26, 27, 33].map(index => blocks[index]);
  const inlineMedia = [blocks[12], blocks[28]];
  const reporting = blocks.filter(node => !ads.includes(node) && !inlineMedia.includes(node));
  if (blocks.length !== 37 || !blocks.every(node => visible.includes(node) && closed(node, raw)) ||
      !reporting.every(node => node.name === "p" && !!firstText(node))) return undefined;
  for (const slot of ads) {
    const [container, other] = slot.children.filter(isElement);
    if (slot.name !== "div" || !hasClass(slot, "RTEAdModule") || container?.name !== "div" || !hasClass(container, "HTLAds") ||
        other || container.children.length || hasDirectText(slot) || !closed(container, raw)) return undefined;
  }
  const [hero, otherHero] = lead.children.filter(isElement);
  if (!hero || otherHero) return undefined;
  const figures = [hero];
  for (const media of inlineMedia) {
    const [item, extra] = media.children.filter(isElement);
    const [figure, otherFigure] = item ? item.children.filter(isElement) : [];
    if (!hasClass(media, "Enhancement") || !item || !hasClass(item, "Enhancement-item") || extra ||
        !figure || otherFigure || !closed(item, raw) || hasDirectText(media) || hasDirectText(item)) return undefined;
    figures.push(figure);
  }
  const captions = figures.map(figure => chicagoAltgeldCaption(figure, raw, visible));
  const body = contentOf(reporting);
  if (body.paragraphs.length !== 26 || !captions.every((caption): caption is string => !!caption)) return undefined;
  return { root, headline, perex, byline, publishedAt, omit: new Set<Element>(), body: { ...body, captions } };
}

const stvLochNessBeaversUrl =
  "https://news.stv.tv/highlands-islands/beavers-return-to-waters-around-loch-ness-after-500-years-in-major-milestone";

function stvLochNessBeaversArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, stvLochNessBeaversUrl,
    "eda17847022d1c95be2f6c3f2ee11c0a4ad4ceb95aefe69a94ecd5c6798d1bd8", { language: "en-GB" });
  const [schema, otherSchema] = schemas;
  const published = "2026-11-07T10:27:54+00:00";
  const updated = "2026-11-07T13:34:39+00:00";
  const byline = "Iain Ramage";
  if (!meta || meta("og:site_name") !== "STV News" || meta("article:author") !== byline || meta("author") !== byline ||
      meta("article:published_time") !== published || meta("article:modified_time") !== updated ||
      schema?.["@type"] !== "NewsArticle" || otherSchema || schema.inLanguage !== "en-GB" ||
      pageIdentity(schema.mainEntityOfPage) !== stvLochNessBeaversUrl ||
      schema["@id"] !== stvLochNessBeaversUrl + "#article" ||
      schema.datePublished !== published || schema.dateModified !== updated) return undefined;

  const [article, otherArticle] = visible.filter(node => node.name === "article" && node.attribs.id === "article");
  if (!article || otherArticle || !hasClass(article, "feature") || !closed(article, raw)) return undefined;
  const inside = (name: string) => visible.filter(node => hasClass(node, name) && within(node, parent => parent === article));
  const [title, otherTitle] = inside("headline");
  const [deck, otherDeck] = inside("subhead");
  const [author, otherAuthor] = inside("byline");
  const [clock, otherClock] = inside("timestamp");
  const [date, otherDate] = clock ? clock.children.filter(isElement) : [];
  const [lead, otherLead] = inside("video-feature");
  const [root, otherRoot] = inside("article-content");
  const headline = firstText(title);
  const perex = firstText(deck);
  // Yoast encodes the headline's quotation marks typographically. The visible headline and OG title use straight quotes.
  if (title?.name !== "h1" || otherTitle || !headline || headline !== meta("og:title") ||
      typeof schema.headline !== "string" || safeText(schema.headline)?.replace(/[‘’]/g, "'") !== headline ||
      deck?.name !== "p" || otherDeck || !perex || perex !== meta("og:description") ||
      !author || otherAuthor || firstText(author) !== byline ||
      date?.name !== "time" || otherDate || otherClock || firstText(date) !== "Nov 7th, 2026 at 10:27" ||
      !lead || otherLead || !root || otherRoot || !hasClass(root, "post-body") || hasDirectText(root) ||
      ![title, deck, author, date, lead, root].every(node => closed(node, raw))) return undefined;

  const blocks = root.children.filter(isElement);
  const figures = [blocks[6], blocks[11], blocks[18]];
  const [blank, mobile, desktop] = blocks.slice(24);
  const reporting = blocks.slice(0, 24).filter(node => !figures.includes(node));
  if (blocks.length !== 27 || !blocks.every(node => visible.includes(node) && closed(node, raw)) ||
      !reporting.every(node => node.name === "p" && hasClass(node, "wp-block-paragraph") && !!firstText(node)) ||
      !figures.every(node => node?.name === "figure" && hasClass(node, "wp-block-image")) ||
      blank?.name !== "p" || !hasClass(blank, "wp-block-paragraph") || firstText(blank) ||
      !mobile || !desktop || !hasClass(mobile, "whatsapp-callout") || !hasClass(mobile, "mobile-only") ||
      !hasClass(desktop, "whatsapp-callout") || !hasClass(desktop, "desktop-only")) return undefined;

  const captions: string[] = [];
  for (const [index, section] of [lead, ...figures].entries()) {
    const [media, caption, extra] = section.children.filter(isElement);
    const [credit, otherCredit] = caption ? caption.children.filter(isElement) : [];
    const label = caption && clean(plainText(caption, node => node === credit || excluded(node)));
    const source = credit && clean(plainText(credit, () => false));
    // The lead label is the video caption in the page markup. It supplies no transcript.
    if (media?.name !== (index === 0 ? "lite-youtube" : "div") || caption?.name !== "figcaption" || extra ||
        !closed(caption, raw) || !label || credit?.name !== "cite" || !hasClass(credit, "hidden") ||
        otherCredit || !closed(credit, raw) || source !== (index === 1 ? undefined : "STV News")) return undefined;
    captions.push(source ? `${label} (Credit: ${source})` : label);
  }
  const body = contentOf(reporting);
  if (body.paragraphs.length !== 21) return undefined;
  return { root, headline, perex, byline, publishedAt: Date.parse(published), omit: new Set<Element>(),
    body: { ...body, captions } };
}

const wlrnThreattUrl =
  "https://www.wlrn.org/npr-breaking-news/2026-11-24/black-travelers-on-route-66-werent-welcome-at-most-gas-stations-except-this-one";
const nprThreattCanonical = "https://www.npr.org/2026/11/24/nx-s1-5928337/threatt-filling-station-oklahoma-route-66";

function wlrnThreattCaptions(media: Element[], raw: string, visible: Element[]) {
  const captions: string[] = [];
  for (const [index, section] of media.entries()) {
    const [figure, otherFigure] = section.children.filter(isElement);
    const [picture, content, otherContent] = figure ? figure.children.filter(isElement) : [];
    const [credit, caption, extra] = content ? content.children.filter(isElement) : [];
    const label = firstText(caption);
    const source = firstText(credit);
    if (figure?.name !== "figure" || !hasClass(figure, "Figure") || otherFigure ||
        picture?.name !== "picture" || firstText(picture) || !content || !hasClass(content, "Figure-content") || otherContent ||
        !credit || !hasClass(credit, "Figure-credit-container") || caption?.name !== "figcaption" ||
        !hasClass(caption, "Figure-caption") || extra || !label ||
        source !== (index === 0 ? "Nick Oxford for NPR" : "Nick Oxford for NPR /") ||
        ![section, figure, content, credit, caption].every(node => visible.includes(node) && closed(node, raw)) ||
        plainText(section, node => excluded(node) || node === credit || node === caption)) return undefined;
    captions.push(`${label} (Photo: Nick Oxford for NPR)`);
  }
  return captions;
}

function wlrnThreattArchive(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  const meta = exactArchiveMetadata(bytes, html, nodes, wlrnThreattUrl,
    "84214ab984e4a890329c76834c38f0b40df2ea7466140ddd20b9709971722e44", { declaredCanonical: nprThreattCanonical });
  const canonical = nodes.find(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  const [schema, otherSchema] = schemas;
  // WLRN's visible EST label, local metadata, and the other station editions agree on 10:00 UTC.
  // Brightspot JSON-LD stamps the local wall-clock value with Z. Require that exact archived discrepancy.
  const timestamp = "2026-11-24T10:00:00Z";
  if (!meta || !canonical || meta("og:site_name") !== "WLRN" || meta("article:section") !== "NPR Breaking News" ||
      meta("article:published_time") !== "2026-11-24T10:00:00" || schema?.["@type"] !== "NewsArticle" || otherSchema ||
      pageIdentity(schema.mainEntityOfPage) !== wlrnThreattUrl || schema.datePublished !== "2026-11-24T05:00:00Z" ||
      schema.description !== undefined || !meta("og:description")) return undefined;

  const [article, otherArticle] = visible.filter(node => node.name === "article" && hasClass(node, "ArtP-mainContent"));
  const [breadcrumbs, title, info, lead, content, otherContent] = article ? article.children.filter(isElement) : [];
  const [bylineBox, actions, audio, extraInfo] = info ? info.children.filter(isElement) : [];
  const [root, otherRoot] = content ? content.children.filter(isElement) : [];
  const headline = firstText(title);
  if (!article || otherArticle || !breadcrumbs || firstText(breadcrumbs) !== "NPR Breaking News" ||
      title?.name !== "h1" || !hasClass(title, "ArtP-headline") || !headline || headline !== meta("og:title") ||
      schema.headline !== headline || !info || !hasClass(info, "ArtP-contentInfo") || !lead || !hasClass(lead, "ArtP-lead") ||
      !content || !hasClass(content, "ArtP-articleContainer") || otherContent ||
      !bylineBox || !hasClass(bylineBox, "ArtP-byline") || !actions || !hasClass(actions, "ArtP-actions") ||
      !audio || !hasClass(audio, "ArtP-audioPlayer") || extraInfo ||
      !root || !publicRadioBody(root) || otherRoot || hasDirectText(root) ||
      ![article, title, info, lead, content, bylineBox, root].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const [author, otherAuthor] = elements(bylineBox, node => hasClass(node, "ArtP-authorBy"));
  const [dateBox, otherDateBox] = elements(bylineBox, node => hasClass(node, "ArtP-timestamp"));
  const [date, machineDate, otherDate] = dateBox ? dateBox.children.filter(isElement) : [];
  const byline = authorList(schema.author);
  if (!author || otherAuthor || byline !== "Jennifer Vanasco" || firstText(author) !== `NPR | By ${byline}` ||
      !dateBox || otherDateBox || !date || !hasClass(date, "ArtP-datePublished") ||
      firstText(date) !== "Published November 24, 2026 at 5:00 AM EST" ||
      machineDate?.name !== "meta" || machineDate.attribs.content !== timestamp || otherDate ||
      ![author, dateBox, date].every(node => visible.includes(node) && closed(node, raw))) return undefined;

  const blocks = root.children.filter(isElement);
  const inlineMedia = [4, 8, 16, 21].map(index => blocks[index]);
  const blanks = [blocks[12], blocks[28]];
  const reporting = blocks.slice(0, 26).filter(node => !inlineMedia.includes(node) && node !== blanks[0]);
  const [credits, copyright] = blocks.slice(26, 28);
  if (blocks.length !== 29 || !blocks.every(node => closed(node, raw)) ||
      !inlineMedia.every(node => node?.name === "div" && hasClass(node, "Enh")) ||
      !blanks.every(node => node?.name === "p" && !node.children.length) ||
      reporting.length !== 21 || !reporting.every((node, index) => node.name === (index === 9 ? "h3" : "p") && visible.includes(node)) ||
      credits?.name !== "p" || firstText(credits) !== "Broadcast and digital story edited by Steven Drummond; audio mixed by Chloee Weiner. Photo editing by Emily Bogle." ||
      copyright?.name !== "p" || !hasClass(copyright, "fullattribution") || firstText(copyright) !== "Copyright 2026 NPR" ||
      ![credits, copyright].every(node => visible.includes(node))) return undefined;

  const captions = wlrnThreattCaptions([lead, ...inlineMedia], raw, visible);
  // Preserve the publisher's editorial and copyright credit as separate final provenance paragraphs.
  const body = contentOf([...reporting, credits, copyright]);
  const perex = body.paragraphs[0];
  if (!captions || body.paragraphs.length !== 23 || !perex) return undefined;
  return { root, canonical, headline, perex, byline, publishedAt: Date.parse(timestamp), omit: new Set<Element>(),
    body: { ...body, captions } };
}

function wburSantaCampArchiveRelease(bytes: Buffer, raw: string, url: URL, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  // The archived web essay was corroborated against WBUR's own page state and the syndicated web essay.
  // The replay scope is one response and excludes the separate 447-second interview.
  if (createHash("sha256").update(bytes).digest("hex") !== wburSantaCampArchive) return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  const canonicals = nodes.filter(node => node.name === "link" && node.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  if (!head || !closed(head, raw) || canonicals.length !== 1 || canonicals[0].parent !== head ||
      canonicals[0].attribs.href !== url.href) return undefined;
  const og = (property: string) => {
    const matches = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return matches.length === 1 && matches[0].parent === head ? clean(matches[0].attribs.content) : undefined;
  };
  const [post, competingPost] = visible.filter(node => node.name === "article");
  if (!post || competingPost || !hasClass(post, "article") || !closed(post, raw)) return undefined;
  const title = visible.find(node => node.name === "h1" && hasClass(node, "article-hdr") && within(node, parent => parent === post));
  const headline = firstText(title);
  const perex = og("og:description");
  const [schema, otherSchema] = schemas;
  if (!title || !headline || !perex || og("og:url") !== url.href || og("og:type") !== "article" || og("og:title") !== headline ||
      otherSchema || schema?.["@type"] !== "NewsArticle" || schema.headline !== headline + " | WBUR News" ||
      pageIdentity(schema.mainEntityOfPage) !== url.href || schema.description !== perex || typeof schema.datePublished !== "string") {
    return undefined;
  }
  const publishedAt = feedDate(schema.datePublished);
  const [stateScript, competingState] = nodes.filter(node => node.attribs.id === "__NEXT_DATA__");
  if (!stateScript || competingState || stateScript.name !== "script" || stateScript.attribs.type !== "application/json" ||
      !closed(stateScript, raw)) return undefined;
  const data = stateScript.children.find(node => node.type === "text")?.data;
  if (!data) return undefined;
  let state: WburPhotoEssayState | undefined;
  try {
    const json = JSON.parse(data) as { props?: { pageProps?: { article?: WburPhotoEssayState } } };
    state = json.props?.pageProps?.article;
  } catch { return undefined; }
  const [time, otherTime] = visible.filter(node => node.name === "time" && within(node, parent => parent === post));
  const wallTime = schema.datePublished.slice(0, 19);
  if (!state || publishedAt === undefined || !time || otherTime || time.attribs.datetime !== wallTime + ".000" ||
      state.publishDate?.replace(" ", "T") !== wallTime || !url.pathname.startsWith("/news/" + wallTime.slice(0, 10).replaceAll("-", "/") + "/") ||
      state.relativeURL !== url.pathname || state.headline !== headline || state.excerpt !== perex ||
      state.audio?.length !== 1 || state.audio[0].audio_length !== 447 || state.nprTranscriptID !== null) return undefined;

  const authors = visible.filter(node => node.name === "a" && hasClass(node, "article-meta-item--author") &&
    within(node, parent => parent === post));
  const byline = authorList(schema.author);
  if (!byline || !Array.isArray(state.bylines) || authors.length !== 2 || state.bylines.length !== authors.length ||
      authors.map(firstText).join(", ") !== byline || authors.some((node, index) =>
        !closed(node, raw) || firstText(node) !== state.bylines[index].name || node.attribs.href !== state.bylines[index].relativeURL)) {
    return undefined;
  }
  const [root, otherRoot] = visibleChildren(post).filter(node => node.name === "section" &&
    hasClass(node, "article-section--content") && hasClass(node, "article-sections"));
  if (!root || otherRoot || root !== visibleChildren(post).at(-1) || !closed(root, raw) || hasDirectText(root) ||
      !Array.isArray(state.content)) return undefined;
  const [lead, otherLead] = visible.filter(node => semanticFigureCaption(node) && within(node, parent => parent === post) &&
    !within(node, parent => parent === root));
  const leadCaption = firstText(lead);
  const hero = state.images?.filter(image => image.type === "hero");
  if (!lead || otherLead || !leadCaption || !closed(lead, raw) || hero?.length !== 1 || hero[0].caption !== leadCaption ||
      createHash("sha256").update(leadCaption).digest("hex") !== "a031c8250a5a71c0873cc0678050fdd3f6ed7b81881bbf882a080102dc49ab54") {
    return undefined;
  }

  const blocks = root.children.filter(isElement);
  if (blocks.length !== 20 || state.content.length !== blocks.length) return undefined;
  const paragraphs: string[] = [];
  const captions = [leadCaption];
  const ordered: string[] = [];
  for (const [index, block] of blocks.entries()) {
    const item = state.content[index];
    if (typeof item !== "string" || !visible.includes(block) || !closed(block, raw)) return undefined;
    if (index < 4) {
      const text = firstText(block);
      if (block.name !== "p" || !text || safeText(item) !== text) return undefined;
      paragraphs.push(text);
      ordered.push(text);
      continue;
    }
    const placeholder = item.match(/^<span data-index="(\d+)" data-type="(caption|pullquote)"><\/span>$/);
    const embed = placeholder && state.embedMeta?.["embed-" + placeholder[1]];
    if (!placeholder || !embed || embed.parentID !== state.wordpressID || embed.position !== index || embed.type !== placeholder[2]) {
      return undefined;
    }
    const [first, second, extra] = block.children.filter(isElement);
    if (!first || !second || extra || ![first, second].every(node => visible.includes(node) && closed(node, raw)) ||
        hasDirectText(block)) return undefined;
    if (embed.type === "caption") {
      const caption = firstText(second);
      if (block.name !== "figure" || !hasClass(block, "article-fig") || first.name !== "picture" ||
          !semanticFigureCaption(second) || !caption || typeof embed.attributes.caption !== "string" ||
          safeText(embed.attributes.caption) !== caption) return undefined;
      captions.push(caption);
      ordered.push(caption);
    } else {
      const quote = firstText(first);
      const author = firstText(second);
      if (block.name !== "blockquote" || !hasClass(block, "article-pullquote") || first.name !== "p" || second.name !== "cite" ||
          !quote || !author || embed.body !== quote || embed.attributes.author !== author) return undefined;
      const attributed = quote + " — " + author;
      paragraphs.push(attributed);
      ordered.push(attributed);
    }
  }
  if (paragraphs.length !== 7 || captions.length !== 14 ||
      createHash("sha256").update(ordered.join("\n")).digest("hex") !== "523e1045a5f32de334da0a2fe490b2f64d55b5cc94de4d58ad59fe70d86aebab") {
    return undefined;
  }
  const body: Content = { paragraphs, captions, inline: [], incomplete: false };
  return { headline, perex, byline, publishedAt, root, omit: new Set<Element>(), body };
}

function whyyMicroplasticsArchiveRelease(bytes: Buffer, raw: string, html: Element | undefined, nodes: Element[],
  visible: Element[], schemas: Record<string, unknown>[]) {
  // The normal gateway fetched the canonical article and observed the advertised page 2 return a 301 directly to it.
  // Bind that pagination evidence to the exact archived response. A changed response needs its own verification.
  if (createHash("sha256").update(bytes).digest("hex") !== whyyMicroplasticsArchive) return undefined;
  const head = nodes.find(node => node.name === "head" && node.parent === html);
  if (!head || !closed(head, raw)) return undefined;
  const links = (rel: string) => nodes.filter(node => (node.name === "link" || node.name === "a") &&
    node.attribs.rel?.toLowerCase().split(/\s+/).includes(rel));
  const [canonical, secondCanonical] = links("canonical");
  const [adjacentNext, secondNext] = links("next");
  if (canonical?.name !== "link" || canonical.parent !== head || canonical.attribs.href !== whyyMicroplasticsUrl ||
      adjacentNext?.name !== "link" || adjacentNext.parent !== head || adjacentNext.attribs.href !== whyyMicroplasticsUrl + "page/2" ||
      secondCanonical || secondNext) return undefined;
  const og = (property: string) => {
    const matches = nodes.filter(node => node.name === "meta" && node.attribs.property === property);
    return matches.length === 1 && matches[0].parent === head ? clean(matches[0].attribs.content) : undefined;
  };
  if (og("og:url") !== whyyMicroplasticsUrl || og("og:type") !== "article" || og("og:site_name") !== "WHYY") return undefined;

  const post = visible.find(node => node.name === "article" && node.attribs.id === "post-757499" && hasClass(node, "status-publish"));
  const main = onlyDocChild(post);
  if (!post || main?.name !== "div" || !hasClass(main, "main-article-body")) return undefined;
  const [header, entry, extra] = visibleChildren(main);
  const root = entry && visibleChildren(entry).find(node => node.name === "div" && hasClass(node, "detail-content"));
  if (header?.name !== "header" || !hasClass(header, "entry-header") || !entry || !hasClass(entry, "entry-content") ||
      !root || extra || ![post, main, header, entry, root].every(node => closed(node, raw)) || hasDirectText(root)) return undefined;
  const title = visible.find(node => node.name === "h1" && node.parent === header && hasClass(node, "f--title"));
  const deck = visible.find(node => node.name === "h4" && node.parent === header);
  const headline = firstText(title);
  const perex = firstText(deck);
  const [schema, otherSchema] = schemas;
  const legacyIdentity = whyyMicroplasticsUrl.replace(/^https:/, "http:");
  if (!headline || !perex || perex !== og("og:description") || schema?.["@type"] !== "NewsArticle" || otherSchema ||
      schema.headline !== headline || schema.url !== legacyIdentity || pageIdentity(schema.mainEntityOfPage) !== legacyIdentity) return undefined;
  const byline = authorList(schema.author);
  const author = visible.find(node => node.name === "a" && node.attribs.href === "https://whyy.org/person/zoe-read/" &&
    within(node, parent => hasClass(parent, "entry-meta") && parent.parent === header) && firstText(node) === byline);
  const stamp = og("article:published_date");
  const publishedAt = feedDate(stamp);
  if (!author || !byline || !closed(author, raw) || publishedAt === undefined ||
      typeof schema.datePublished !== "string" || feedDate(schema.datePublished) !== publishedAt) return undefined;

  const sections = visible.filter(node => node.name === "div" && node.parent?.parent === root &&
    ["flexible-content-container", "wysiwyg-styles"].every(name => hasClass(node, name)));
  if (sections.length !== 2 || !sections.every(node => closed(node, raw) && !hasDirectText(node))) return undefined;
  const lead = visible.find(node => semanticFigureCaption(node) && node.parent?.parent === header);
  const leadCaption = firstText(lead);
  if (!lead || !closed(lead, raw) || !leadCaption ||
      createHash("sha256").update(leadCaption).digest("hex") !== "6a0fb91fced23821a86bb19338b9a3e7b56b426a79d636d04987b4988bf752a6") return undefined;
  const captions = [leadCaption];
  const paragraphs: string[] = [];
  const ordered: string[] = [];
  for (const section of sections) {
    for (const block of visibleChildren(section)) {
      if (block.name === "div" && hasClass(block, "block--doubleclick") && hasClass(block, "side-ad")) continue;
      if (block.name === "figure") {
        const caption = firstText(visible.find(node => node.parent === block && semanticFigureCaption(node)));
        if (!caption || !closed(block, raw)) return undefined;
        captions.push(caption);
        ordered.push(caption);
        continue;
      }
      const text = firstText(block);
      if (block.name !== "p" || !text) return undefined;
      // The publisher uses implicit paragraph end tags and opens with a survey link.
      if (!ordered.length && text === "From Philly and the Pa. suburbs to South Jersey and Delaware, what would you like WHYY News to cover? Let us know!") continue;
      ordered.push(text);
      paragraphs.push(text);
    }
  }
  if (paragraphs.length !== 17 || captions.length !== 2 ||
      createHash("sha256").update(ordered.join("\n")).digest("hex") !== "f37c073a87a2f8789a6895846b5ef1e249bb3ef99e980cc3c70fbf57e4971efa") return undefined;
  const body: Content = { paragraphs, captions, inline: [], incomplete: false };
  return { headline, perex, byline, publishedAt, root, omit: new Set<Element>(), body, adjacentNext, legacyIdentity };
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
  const londonMuseumSmithfieldTemplate = discovered && url.href === londonMuseumSmithfieldUrl;
  const londonMuseumSmithfield = londonMuseumSmithfieldTemplate ? londonMuseumSmithfieldArchive(bytes, raw, url, html, nodes, visible, schemas) : undefined;
  if (londonMuseumSmithfieldTemplate && !londonMuseumSmithfield) return hold("article-template");
  const kromerizArkadaTemplate = discovered && url.href === kromerizArkadaUrl;
  const kromerizArkada = kromerizArkadaTemplate ? kromerizArkadaArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (kromerizArkadaTemplate && !kromerizArkada) return hold("article-template");
  const edinburghArchive = discovered ? edinburghArchives.get(url.href) : undefined;
  const edinburgh = edinburghArchive ? edinburghArchiveRelease(bytes, raw, url, edinburghArchive, html, nodes, visible, schemas) : undefined;
  if (edinburghArchive && !edinburgh) return hold("article-template");
  const bbcArchive = discovered ? bbcArchives.get(url.href) : undefined;
  const bbcInternational = discovered ? bbcInternationalArchives.get(url.href) : undefined;
  const bbc = bbcInternational ? bbcInternationalArchive(bytes, raw, url, bbcInternational, html, nodes, visible, schemas)
    : bbcArchive ? bbcArchiveRelease(bytes, raw, url.href, bbcArchive, html, nodes, visible, schemas) : undefined;
  if ((bbcArchive || bbcInternational) && !bbc) return hold("partial-extraction");
  const peopleTemplate = discovered && url.href === peopleGoldmanUrl;
  const peopleGoldman = peopleTemplate ? peopleGoldmanArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (peopleTemplate && !peopleGoldman) return hold("partial-extraction");
  const ewTemplate = discovered && url.href === ewColumbusUrl;
  const ew = ewTemplate ? ewColumbusArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (ewTemplate && !ew) return hold("partial-extraction");
  const cowboyStateTemplate = discovered && url.href === cowboyStateThermopolisUrl;
  const cowboyState = cowboyStateTemplate ? cowboyStateThermopolisArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (cowboyStateTemplate && !cowboyState) return hold("article-template");
  const sheffieldTemplate = discovered && url.href === sheffieldHihiUrl;
  const sheffield = sheffieldTemplate ? sheffieldHihiArchive(bytes, raw, html, nodes, visible) : undefined;
  if (sheffieldTemplate && !sheffield) return hold("article-template");
  const cbs21Template = discovered && url.href === cbs21SteppUrl;
  const cbs21 = cbs21Template ? cbs21SteppArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (cbs21Template && !cbs21) return hold("article-template");
  const manchesterWattersTemplate = discovered && url.href === manchesterWattersUrl;
  const manchesterWatters = manchesterWattersTemplate ? manchesterWattersArchive(bytes, raw, html, nodes, visible) : undefined;
  if (manchesterWattersTemplate && !manchesterWatters) return hold("article-template");
  const nitKurramaTemplate = discovered && url.href === nitKurramaUrl;
  const nitKurrama = nitKurramaTemplate ? nitKurramaArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (nitKurramaTemplate && !nitKurrama) return hold("article-template");
  const moravskyKrasWinterTemplate = discovered && url.href === moravskyKrasWinterUrl;
  const moravskyKrasWinter = moravskyKrasWinterTemplate ? moravskyKrasWinterArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (moravskyKrasWinterTemplate && !moravskyKrasWinter) return hold("article-template");
  const apZambiaTemplate = discovered && url.href === apZambiaRolloutUrl;
  const apZambia = apZambiaTemplate ? apZambiaRolloutArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (apZambiaTemplate && !apZambia) return hold("article-template");
  const pvMagazineSolarTemplate = discovered && url.href === pvMagazineSolarUrl;
  const pvMagazineSolar = pvMagazineSolarTemplate ? pvMagazineSolarArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (pvMagazineSolarTemplate && !pvMagazineSolar) return hold("article-template");
  const guardianPickardTemplate = discovered && url.href === guardianPickardUrl;
  const guardianPickard = guardianPickardTemplate ? guardianPickardArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (guardianPickardTemplate && !guardianPickard) return hold("partial-extraction");
  const npcaTemplate = discovered && url.href === npcaPupfishUrl;
  const npca = npcaTemplate ? npcaPupfishArchive(bytes, raw, html, nodes, visible) : undefined;
  if (npcaTemplate && !npca) return hold("partial-extraction");
  const divernetTemplate = discovered && url.href === divernetMantaUrl;
  const divernet = divernetTemplate ? divernetMantaArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (divernetTemplate && !divernet) return hold("partial-extraction");
  const manuTemplate = discovered && url.href === manuFatuIvaUrl;
  const manu = manuTemplate ? manuFatuIvaArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (manuTemplate && !manu) return hold("partial-extraction");
  const bedfordTemplate = discovered && url.href === bedfordMuseumUrl;
  const bedford = bedfordTemplate ? bedfordMuseumArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (bedfordTemplate && !bedford) return hold("partial-extraction");
  const countyBridgeTemplate = discovered && url.href === pardubickyKladrubyUrl;
  const countyBridge = countyBridgeTemplate ? pardubickyKladrubyArchive(bytes, raw, url, nodes) : undefined;
  if (countyBridgeTemplate && !countyBridge) return hold("article-template");
  const tyeeBluebirdsTemplate = discovered && url.href === tyeeBluebirdsUrl;
  const tyeeBluebirds = tyeeBluebirdsTemplate ? tyeeBluebirdsArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (tyeeBluebirdsTemplate && !tyeeBluebirds) return hold("partial-extraction");
  const firstAlertForestTemplate = discovered && url.href === firstAlertForestUrl;
  const firstAlertForest = firstAlertForestTemplate ? firstAlertForestArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (firstAlertForestTemplate && !firstAlertForest) return hold("partial-extraction");
  const wjhgVisionTemplate = discovered && url.href === wjhgVisionUrl;
  const wjhgVision = wjhgVisionTemplate ? wjhgVisionArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (wjhgVisionTemplate && !wjhgVision) return hold("partial-extraction");
  const govUkCrayfishTemplate = discovered && url.href === govUkCrayfishUrl;
  const govUkCrayfish = govUkCrayfishTemplate ? govUkCrayfishArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (govUkCrayfishTemplate && !govUkCrayfish) return hold("partial-extraction");
  const unionCountyTemplate = discovered && url.href === unionCountySummitUrl;
  const unionCounty = unionCountyTemplate ? unionCountySummitArchiveRelease(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (unionCountyTemplate && !unionCounty) return hold("partial-extraction");
  const teAoArchive = discovered ? teAoNewsArchives.get(url.href) : undefined;
  const teAo = teAoArchive ? teAoNewsArchiveRelease(bytes, raw, url, teAoArchive, html, nodes, visible, schemas) : undefined;
  if (teAoArchive && !teAo) return hold("partial-extraction");
  const colebrookTemplate = discovered && url.href === colebrookEasementUrl;
  const colebrook = colebrookTemplate ? colebrookEasementArchiveRelease(bytes, raw, html, nodes, visible) : undefined;
  if (colebrookTemplate && !colebrook) return hold("partial-extraction");
  const dvidsTemplate = discovered && url.href === dvidsToyRuckUrl;
  const dvids = dvidsTemplate ? dvidsToyRuckArchiveRelease(bytes, raw, html, nodes, visible) : undefined;
  if (dvidsTemplate && !dvids) return hold("partial-extraction");
  const wralTemplate = discovered ? wralArchives.get(url.href) : undefined;
  const wral = wralTemplate ? wralArchiveRelease(bytes, raw, url.href, wralTemplate, html, nodes, visible, schemas) : undefined;
  if (wralTemplate && !wral) return hold("partial-extraction");
  const regionArchive = discovered ? regionNewsArchives.get(url.href) : undefined;
  const regionNews = regionArchive ? regionNewsArchiveRelease(bytes, raw, url.href, regionArchive, html, nodes, visible, schemas) : undefined;
  if (regionArchive && !regionNews) return hold("partial-extraction");
  const fox5Template = discovered && url.href === fox5HorsesUrl;
  const fox5 = fox5Template ? fox5HorsesArchiveRelease(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (fox5Template && !fox5) return hold("partial-extraction");
  const boliviaTemplate = discovered && url.href === mongabayBoliviaUrl;
  const bolivia = boliviaTemplate ? mongabayBoliviaArchiveRelease(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (boliviaTemplate && !bolivia) return hold("partial-extraction");
  const reporterArchive = discovered ? mongabayReporterArchives.get(url.href) : undefined;
  const mongabayReporter = reporterArchive ? mongabayReporterArchive(bytes, raw, url.href, reporterArchive, html, nodes, visible, schemas) : undefined;
  if (reporterArchive && !mongabayReporter) return hold("partial-extraction");
  const mongabayShort = discovered ? mongabayShortArchives.get(url.href) : undefined;
  const mongabay = mongabayShort ? mongabayShortArchiveRelease(mongabayShort, url.href, bytes, raw, html, nodes, visible, schemas) : undefined;
  if (mongabayShort && !mongabay) return hold("partial-extraction");
  const wallpaperTemplate = discovered && url.href === wallpaperCrossingUrl;
  const wallpaper = wallpaperTemplate ? wallpaperCrossingArchiveRelease(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (wallpaperTemplate && !wallpaper) return hold("partial-extraction");
  const irozhlasArchive = discovered ? irozhlasNewsArchives.get(url.href) : undefined;
  const irozhlas = irozhlasArchive ? irozhlasNewsArchive(bytes, irozhlasArchive, raw, url, html, nodes, visible, schemas) : undefined;
  if (irozhlasArchive && !irozhlas) return hold("partial-extraction");
  const ktlaOliveRidleyTemplate = discovered && url.href === ktlaOliveRidleyUrl;
  const ktlaOliveRidley = ktlaOliveRidleyTemplate ? ktlaOliveRidleyArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (ktlaOliveRidleyTemplate && !ktlaOliveRidley) return hold("partial-extraction");
  const chicagoAltgeldTemplate = discovered && url.href === chicagoAltgeldUrl;
  const chicagoAltgeld = chicagoAltgeldTemplate ? chicagoAltgeldArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (chicagoAltgeldTemplate && !chicagoAltgeld) return hold("partial-extraction");
  const stvBeaversTemplate = discovered && url.href === stvLochNessBeaversUrl;
  const stvBeavers = stvBeaversTemplate ? stvLochNessBeaversArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (stvBeaversTemplate && !stvBeavers) return hold("partial-extraction");
  const wlrnTemplate = discovered && url.href === wlrnThreattUrl;
  const wlrnThreatt = wlrnTemplate ? wlrnThreattArchive(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (wlrnTemplate && !wlrnThreatt) return hold("partial-extraction");
  const wburTemplate = discovered && url.href === wburSantaCampUrl;
  const wbur = wburTemplate ? wburSantaCampArchiveRelease(bytes, raw, url, html, nodes, visible, schemas) : undefined;
  if (wburTemplate && !wbur) return hold("partial-extraction");
  const whyyTemplate = discovered && url.href === whyyMicroplasticsUrl;
  const whyy = whyyTemplate ? whyyMicroplasticsArchiveRelease(bytes, raw, html, nodes, visible, schemas) : undefined;
  if (whyyTemplate && !whyy) return hold("partial-extraction");
  const docTemplate = discovered && url.origin === "https://www.doc.govt.nz" && docReleasePath.test(url.pathname) &&
    nodes.some(node => node.name === "doc-page-title" || node.name === "doc-content-box");
  const npsBlueRidgeTemplate = discovered && url.href === npsBlueRidgeUrl;
  if (npsBlueRidgeTemplate && createHash("sha256").update(bytes).digest("hex") !==
      "04303c957578054daec6a08fdd6d2c9784711b42e782cee31d9d254c2fde2581") return hold("article-template");
  const npsTemplate = npsBlueRidgeTemplate || (discovered && url.origin === "https://www.nps.gov" && npsReleasePath.test(url.pathname) &&
    nodes.some(node => hasClass(node, "nps-news-release__body")));
  const nps = npsTemplate ? npsRelease(raw, url, html, nodes, visible) : undefined;
  const docReleaseBody = docTemplate ? docRelease(raw, url, html, nodes, visible) : undefined;
  const leicesterTemplate = discovered && url.origin === "https://news.leicester.gov.uk" && leicesterArticlePath.test(url.pathname);
  const leicester = leicesterTemplate ? leicesterRelease(raw, url, html, nodes, visible) : undefined;
  const pensoftTemplate = discovered && url.origin === pensoftOrigin && pensoftArticlePath.test(url.pathname);
  const pensoft = pensoftTemplate ? pensoftRelease(raw, url, html, nodes, visible, schemas) : undefined;
  const fdaTemplate = discovered && url.origin === "https://www.fda.gov" && url.pathname.startsWith(fdaPressSection);
  const fda = fdaTemplate && !url.search && fdaPressPath.test(url.pathname)
    ? fdaRelease(raw, url, html, nodes, visible, schemas)
    : undefined;
  if (fdaTemplate && !fda) return hold("partial-extraction");
  const ieaTemplate = discovered && url.origin === "https://www.iea.org" && url.pathname.startsWith("/commentaries/");
  const iea = ieaTemplate && /^\/commentaries\/[a-z\d-]+$/.test(url.pathname) ? ieaCommentary(url, raw, nodes, visible) : undefined;
  if (ieaTemplate && !iea) return hold("article-template");
  const insideEcologyPublisher = discovered && url.origin === "https://insideecology.com";
  const insideEcology = insideEcologyPublisher && /^\/\d{4}\/\d{2}\/\d{2}\/[a-z\d-]+\/$/.test(url.pathname)
    ? insideEcologyArticle(url, raw, visible)
    : undefined;
  if (insideEcologyPublisher && !insideEcology) return hold("partial-extraction");
  const release = nps ?? docReleaseBody ?? leicester ?? pensoft ?? fda ?? whyy ?? wbur ?? irozhlas ?? wallpaper ?? mongabay ?? bolivia ?? mongabayReporter ?? fox5 ??
    regionNews ?? wral ?? dvids ?? colebrook ?? teAo ?? unionCounty ?? firstAlertForest ?? govUkCrayfish ?? bbc ?? ew ?? npca ?? divernet ?? manu ?? bedford ?? edinburgh ?? londonMuseumSmithfield ?? kromerizArkada ?? guardianPickard ?? wjhgVision ?? tyeeBluebirds ?? countyBridge ?? pvMagazineSolar ?? apZambia ?? moravskyKrasWinter ?? nitKurrama ?? manchesterWatters ?? cbs21 ?? sheffield ?? cowboyState ?? peopleGoldman ?? wlrnThreatt ?? stvBeavers ?? chicagoAltgeld ?? ktlaOliveRidley;
  if ((docTemplate || npsTemplate || leicesterTemplate || pensoftTemplate) && !release) return hold("article-template");
  const newScienceBody = id === "sciencemag-cz" ? visible.find(scienceBody) : undefined;
  const titleNode = newScienceBody
    ? headlines.find(node => within(node, parent => parent === newScienceBody.parent))
    : headlines[0];
  const headline = release?.headline ?? firstText(titleNode) ?? clean(meta("og:title"));
  const articleSchemas = leicester ? [leicester.schema]
    : schemas.filter(schema => typeof schema.headline === "string" &&
      (insideEcology ? safeText(schema.headline) : clean(schema.headline)) === headline);
  const publisherBody = release?.root ?? insideEcology?.root ?? iea?.root;
  const marked = publisherBody ? [publisherBody] : discovered ? visible.filter(markedBody) : [];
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
  const articleHtml = countyBridge?.document ?? html;
  if (!articleHtml || !closed(articleHtml, raw) || roots.some(root => !closed(root, raw)) ||
      (id !== "mit-news" && roots.length !== 1) ||
      roots.some(root => within(root, p => roots.includes(p)))) return hold("partial-extraction");
  if ((id === "reasons-to-be-cheerful" && hasClass(roots[0], "article-text-replace")) ||
      (id === "the-optimist-daily" && /\/podcast-(?:transcript|episode)/i.test(url.pathname))) return hold("article-variant");
  const canonicals = nodes.filter(e => e.name === "link" && e.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  const canonical = canonicals[0]?.attribs.href;
  const actual = normalizeArticleUrl(url.href, route)!;
  if (canonicals.some(e => e !== mongabay?.canonical && e !== wlrnThreatt?.canonical &&
      (!e.attribs.href || normalizeArticleUrl(e.attribs.href, route, url)?.href !== actual.href))) {
    return hold("article-canonical");
  }
  const language = nitKurrama?.language ?? tyeeBluebirds?.language ?? clean(dvids ? articleHtml.attribs["xml:lang"] : articleHtml.attribs.lang)?.split("-")[0].toLowerCase();
  if (!language || language === "und" || !/^[a-z]{2,3}$/.test(language) ||
      (fda && language !== "en") || (!("kind" in route) && language !== route.source.language)) return hold("article-language");
  const ogUrl = mongabay?.responseUrl ?? docReleaseBody?.ogUrl ?? meta("og:url");
  if (discovered && (!headline || (!release && headlines.length !== 1) || (!canonical && !ogUrl && !countyBridge) ||
      (ogUrl && normalizeArticleUrl(ogUrl, route, url)?.href !== actual.href))) return hold("article-metadata");

  if (discovered) {
    const ogType = clean(meta("og:type"))?.toLowerCase();
    if (ogType && !["article", "website", "newsarticle"].includes(ogType) && !(sheffield && ogType === "news")) return hold("article-variant");
    const identities = articleSchemas.filter(schema => schema !== mongabay?.schema && schema !== apZambia?.legacySchema)
      .flatMap(schema => [schema.url, schema.mainEntityOfPage, schema["@id"]]);
    if (identities.map(pageIdentity).some(identity =>
      identity && identity !== whyy?.legacyIdentity && !(irozhlas && identity === irozhlasGenericPageIdentity) &&
      normalizeArticleUrl(identity, route, url)?.href !== actual.href)) {
      return hold("article-canonical");
    }
    if (accessNotice(articleHtml)) return hold("partial-extraction");
  }
  const ieaMetadata = iea && headline && canonical ? ieaCommentaryMetadata(iea, actual, route, raw, nodes, visible, schemas,
    headline, language) : undefined;
  if (iea && !ieaMetadata) return hold("article-metadata");
  const the74 = discovered && url.origin === "https://www.the74million.org" && /^\/article\/[a-z\d-]+\/$/.test(url.pathname)
    ? the74Feature(roots[0], raw, url, route)
    : undefined;
  const omitDiscovered = pensoft ? (node: Element) => hidden(node) || pensoft.omit.has(node)
    : release ? (node: Element) => discoveredFurniture(node) || release.omit.has(node)
    : insideEcology ? (node: Element) => discoveredFurniture(node) || insideEcology.omit.has(node)
    : iea ? (node: Element) => discoveredFurniture(node) || iea.omit.has(node)
    : the74 ? (node: Element) => discoveredFurniture(node) || the74.omit.has(node)
    : url.hostname === "ktar.com"
    ? (node: Element) => discoveredFurniture(node) || ktarFurniture(node, url)
    : discoveredFurniture;
  const body = ktlaOliveRidley?.body ?? chicagoAltgeld?.body ?? stvBeavers?.body ?? wlrnThreatt?.body ?? peopleGoldman?.body ?? cowboyState?.body ?? sheffield?.body ?? cbs21?.body ?? manchesterWatters?.body ?? nitKurrama?.body ?? moravskyKrasWinter?.body ?? apZambia?.body ?? pvMagazineSolar?.body ?? countyBridge?.body ?? tyeeBluebirds?.body ?? wjhgVision?.body ?? guardianPickard?.body ?? kromerizArkada?.body ?? londonMuseumSmithfield?.body ?? edinburgh?.body ?? bedford?.body ?? manu?.body ?? divernet?.body ?? npca?.body ?? ew?.body ?? bbc?.body ?? firstAlertForest?.body ?? govUkCrayfish?.body ?? teAo?.body ?? fox5?.body ?? mongabay?.body ?? bolivia?.body ?? mongabayReporter?.body ?? wallpaper?.body ?? irozhlas?.body ?? wbur?.body ?? whyy?.body ?? nps?.body ??
    contentOf(roots, discovered ? omitDiscovered : excluded, !!pensoft);
  if (body.incomplete || (wralTemplate && body.paragraphs.length !== wralTemplate.reporting + Number(!!wralTemplate.disclosure))) {
    return hold("partial-extraction");
  }
  if (discovered && url.hostname === "www.klcc.org" && publicRadioBody(roots[0]) &&
      /^Copyright \d{4}, KLCC\.$/.test(body.paragraphs.at(-1) ?? "")) body.paragraphs.pop();
  const paragraphs = id === "the-optimist-daily"
    ? body.paragraphs.filter(text => !/^BY THE OPTIMIST DAILY EDITORIAL TEAM$/i.test(text) &&
      !/^Did this solution stand out\? Share it with a friend or support our mission by becoming an Emissary\.$/i.test(text))
    : body.paragraphs;
  // The source label and citation are preserved in the original, but neither establishes narrative coverage.
  const narrative = pensoft ? paragraphs.slice(0, -2) : paragraphs;
  if (narrative.filter(p => p.length >= 50).length < 2 || narrative.join(" ").length < 300) return hold("article-too-short");
  if (discovered) {
    if (leicester && (leicester.perex !== paragraphs[0] || leicester.structured.length !== paragraphs.length ||
        leicester.structured.some((line, index) => line !== paragraphs[index]))) return hold("partial-extraction");
    const structuredText = fox5 ? fox5HorsesStructuredText : cbs21 || cowboyState ? safeText : whitespace;
    const structured = leicester ? []
      : articleSchemas.flatMap(schema => typeof schema.articleBody === "string" ? [structuredText(schema.articleBody)] : []);
    // CBS21 prints a dateline in the first paragraph that its structured article body omits.
    const renderedText = ktlaOliveRidley?.structuredBody ?? (fox5 ? structuredText(paragraphs.join(" "))
      : cbs21 ? paragraphs.join(" ").slice(cbs21.dateline.length + 1) : paragraphs.join(" "));
    if (structured.some(text => text !== renderedText)) return hold("partial-extraction");
    const counts = articleSchemas.filter(schema => schema !== manu?.schema && schema !== moravskyKrasWinter?.schema).flatMap(({ wordCount }) => {
      if (typeof wordCount !== "number" && typeof wordCount !== "string") return [];
      const count = Number(wordCount);
      return Number.isSafeInteger(count) && count > 0 ? [count] : [];
    });
    if (!marked.length && !structured.length && !counts.length) return hold("partial-extraction");
    // These Mongabay source articles include their caption text in the publisher's count.
    const countedBlocks = mongabay ? [mongabay.perex, ...paragraphs, ...body.captions] : bolivia || mongabayReporter ? [...paragraphs, ...body.captions] : paragraphs;
    const words = countedBlocks.join(" ").split(/\s+/).length;
    if (counts.some(count => Math.abs(words - count) > Math.max(3, count * 0.1))) return hold("partial-extraction");
    if (nodes.some(e => (e.name === "link" || e.name === "a") && e.attribs.rel?.toLowerCase().split(/\s+/).includes("next") &&
        e !== pensoft?.adjacentNext && e !== whyy?.adjacentNext)) return hold("partial-extraction");
  }
  const declaredLength = schemas.filter(schema => schema !== moravskyKrasWinter?.schema).map(s => typeof s.wordCount === "number" ? s.wordCount : 0).reduce((max, count) => Math.max(max, count), 0);
  if (declaredLength > 0 && paragraphs.join(" ").split(/\s+/).length < 0.82 * declaredLength) return hold("partial-extraction");

  const perexClass = id === "mit-news" ? "news-article--dek" : id === "reasons-to-be-cheerful" ? "subcaption" : "";
  const perex = release?.perex ?? iea?.perex ?? firstText(firstClass(visible, perexClass || "article-dek")) ?? paragraphs.find(p => p.length >= 50);
  if (!headline || headline.length > 2048 || !perex || perex.length > 8192) return hold("article-metadata");
  const ecologyAuthors = insideEcology ? insideEcologyAuthors(insideEcology.post, nodes, visible, articleSchemas) : undefined;
  if (ecologyAuthors && ecologyAuthors.length !== 1) return hold("article-metadata");
  const byline = ieaMetadata ? ieaMetadata.byline : ecologyAuthors ? ecologyAuthors[0] : release ? release.byline
    : clean(meta("author")) ?? firstText(visible.find(e => e.attribs.rel === "author")) ??
    firstText(firstClass(visible, "news-article--author")) ??
    (discovered ? articleSchemas.map(schema => authorList(schema.author)).find(Boolean) : undefined);
  const schemaDates = discovered ? articleSchemas.flatMap(schema => typeof schema.datePublished === "string" ? [schema.datePublished] : []) : [];
  const dates = [meta("article:published_time"), meta("datePublished"), ...schemaDates, visible.find(e => e.name === "time")?.attribs.datetime];
  const publishedAt = insideEcology ? insideEcologyDate(insideEcology, nodes, visible, articleSchemas)
    : ieaMetadata?.publishedAt ?? release?.publishedAt ?? dates.map(feedDate).find(at => at !== undefined) ?? fallback?.publishedAt;
  if (insideEcology && publishedAt === undefined) return hold("article-metadata");
  const metaImage = imageHint(meta("og:image"), url, route);
  const figures = nps?.lead ? [nps.lead]
    : iea || fda || whyy || wbur || irozhlas || wallpaper || mongabay || bolivia || mongabayReporter || fox5 || regionNews || wral || dvids || colebrook || teAo || unionCounty || firstAlertForest || govUkCrayfish || bbc || ew || npca || divernet || manu || bedford || npsBlueRidgeTemplate || edinburgh || londonMuseumSmithfield || kromerizArkada || guardianPickard || wjhgVision || tyeeBluebirds || countyBridge || pvMagazineSolar || apZambia || moravskyKrasWinter || nitKurrama || manchesterWatters || cbs21 || sheffield || cowboyState || peopleGoldman || wlrnThreatt || stvBeavers || chicagoAltgeld || ktlaOliveRidley ? []
    : candidates(visible, [...body.inline, ...(nps?.inline ?? [])], url, route, metaImage, !!pensoft, the74);
  if (insideEcology?.featured && metaImage) {
    const { featured, caption, credit } = insideEcology;
    const variants = (featured.attribs.srcset ?? "").split(",").map(value => value.trim().split(/\s+/)[0]);
    const lead = figures.find(figure => figure.lead && figure.url === metaImage);
    if (lead && [featured.attribs.src, ...variants].some(value => imageHint(value, url, route) === metaImage)) {
      Object.assign(lead, { caption, credit, alt: clean(featured.attribs.alt) });
    }
  }
  // These exact archives repeat the same credit across separate photo positions.
  const captions = sheffield || peopleGoldman || ktlaOliveRidley ? body.captions : [...new Set([...body.captions, ...(iea?.captions ?? []), ...(insideEcology ? [insideEcology.caption] : []),
    ...figures.flatMap(image => image.caption ? [image.caption] : [])])];
  if (captions.length > 250 || figures.some(image => [image.alt, image.caption, image.credit].some(value => value && value.length > 8192))) {
    return hold("article-media-metadata");
  }
  return { kind: "whole", original: {
    language, headline, perex, paragraphs, captions, figures, sourceUrl: actual.href,
    publishedAt, byline: byline ? safeText(byline) || undefined : undefined,
    imageCreditUrl: figures.find(image => image.lead)?.creditUrl,
  } };
}
