import { DomUtils, parseDocument } from "htmlparser2";
import { parseStory } from "../../worker/editorial-review/story";
import briefs from "./reddit-briefs.json";

function target(postId: string, publisherHeadline: string, editorialIntro: string, identity: RegExp[], publisherByline?: string) {
  const match = briefs.find(brief => brief.postId === postId);
  if (!match) throw new Error("Missing editorial brief for " + postId);
  const { postId: id, ...brief } = match;
  return {
    brief: {
      ...brief, id: "reddit-" + id, kind: "brief" as const, language: "en",
      discoveryUrl: "https://www.reddit.com/r/UpliftingNews/comments/" + id + "/",
    },
    publisherHeadline, editorialIntro, identity, publisherByline,
  };
}

export const importTargets = {
  guardian: target(
    "1y8rkp9",
    "‘A fight to demand that humans are worth investing in’: Theaster Gates on taking over America’s last porcelain factory",
    "Artist Theaster Gates took over an Illinois factory to help its workers keep the craft of porcelain making alive.",
    [/\bTheaster Gates\b/iu, /\bPickard\b/iu],
    "Erin Feher",
  ),
  "red-cross": target(
    "1y7cj9c",
    "Days Before Thanksgiving, Teen Saves His Father’s Life With CPR",
    "When his father went into cardiac arrest, Jeremiah Stepp used CPR he had recently learned at school.",
    [/\b(?:Jeremiah|Stepp)\b/iu, /\bCPR\b/iu],
  ),
};
export type ImportTarget = typeof importTargets[keyof typeof importTargets];

type Element = ReturnType<typeof DomUtils.findAll>[number];
type Node = Element["children"][number];
interface Block { text: string; tag: string }
interface TextLine { text: string; index: number }

const normalize = (value: string) => value.replace(/\s+/gu, " ").trim();
const bylinePattern = /^By(?:\s+(?:\p{Lu}[\p{L}.'’\-]*|and|the|of|for)){1,12}$/u;
const truncated = /^(?:continue reading|read (?:the |this )?(?:full|rest of the) (?:article|story)|sign in to (?:continue|read)|(?:subscribe|register) to (?:continue|read)|this article is (?:for subscribers|available to subscribers))\b/iu;
const boilerplate = /^(?:skip to (?:main )?content|share(?: this article)?|print(?: this article)?|sign in|log in|accept (?:all )?cookies|advertisement|related (?:articles|stories)|most viewed|back to top|donate(?: now)?|give blood|find a class|all rights reserved\.?)$/iu;
const sentenceEnd = /[.!?]["'”’»\])]*$/u;
const guardianFooter = /^(?:Explore more on these topics|Reuse this content)$/iu;

function tagMarker(node: Element) {
  const { id, class: className, itemprop, "data-gu-name": guardianName, "data-component": component } = node.attribs;
  return [id, className, itemprop, guardianName, component].filter(Boolean).join(" ");
}

const leadMarker = /(?:^|[\s_-])(?:standfirst|subheadline|subheading|subtitle|dek|article[-_]summary)(?=$|[\s_-])/iu;
const bylineMarker = /(?:^|[\s_-])(?:author|byline)(?=$|[\s_-])/iu;
const creditMarker = /(?:^|[\s_-])(?:attribution|article[-_]credit|reprint[-_]credit)(?=$|[\s_-])/iu;
const bodyMarker = /(?:^|[\s_-])(?:articlebody|article[-_]body|article[-_]content|story[-_]body|content__article-body)(?=$|[\s_-])/iu;

function excluded(node: Element) {
  const { hidden, "aria-hidden": ariaHidden, role, style } = node.attribs;
  return /^(?:aside|button|dialog|footer|form|iframe|nav|noscript|script|style|template|svg|time|figure)$/u.test(node.name) ||
    hidden !== undefined || ariaHidden === "true" || /^(?:navigation|complementary|banner|contentinfo)$/u.test(role ?? "") ||
    /(?:display\s*:\s*none|visibility\s*:\s*hidden)/iu.test(style ?? "") ||
    /(?:^|[\s_-])(?:cookie|newsletter|paywall|sharing|share|related|social|advertisement|ad-slot|breadcrumb|submeta|recommendations)(?=$|[\s_-])/iu.test(tagMarker(node));
}

function visibleElements(nodes: Node[], matches: (node: Element) => boolean): Element[] {
  const found: Element[] = [];
  function visit(children: Node[]) {
    for (const node of children) {
      if (!DomUtils.isTag(node) || excluded(node)) continue;
      if (matches(node)) found.push(node);
      visit(node.children);
    }
  }
  visit(nodes);
  return found;
}

function outermost(nodes: Element[]) {
  const candidates = new Set(nodes);
  return nodes.filter(node => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (DomUtils.isTag(parent) && candidates.has(parent)) return false;
    }
    return true;
  });
}

function articleContaining(element: Element, articles: Element[]) {
  for (let node: Element["parent"] | Element = element; node; node = node.parent) {
    if (DomUtils.isTag(node) && articles.includes(node)) return node;
  }
}

function collectBlocks(nodes: Node[], skip: Set<Element>, initialTag = "p"): Block[] {
  const blocks: Block[] = [];
  let buffer = "";
  function flush(tag: string) {
    const text = normalize(buffer);
    if (text) blocks.push({ text, tag });
    buffer = "";
  }
  function visit(children: Node[], tag: string) {
    for (const child of children) {
      if (DomUtils.isText(child)) {
        buffer += child.data;
      } else if (DomUtils.isTag(child) && !excluded(child) && !skip.has(child)) {
        if (child.name === "br") {
          flush(tag);
        } else if (/^(?:article|address|blockquote|dd|div|dt|h[1-6]|header|li|main|p|section|td)$/u.test(child.name)) {
          flush(tag);
          visit(child.children, child.name);
          flush(child.name);
        } else {
          visit(child.children, tag);
        }
      }
    }
  }
  visit(nodes, initialTag);
  flush(initialTag);
  return blocks;
}

function sourceMatches(value: string, expected: string) {
  if (!value || /^[?#]/u.test(value)) return false;
  const original = new URL(expected);
  const candidate = URL.parse(value, original);
  return candidate && ["http:", "https:"].includes(candidate.protocol) &&
    !candidate.username && !candidate.password && !candidate.port &&
    candidate.hostname.replace(/^www\./u, "") === original.hostname.replace(/^www\./u, "") &&
    candidate.pathname.replace(/\/$/u, "") === original.pathname.replace(/\/$/u, "");
}

function readHtml(input: string, target: ImportTarget) {
  const { children } = parseDocument(input, { withEndIndices: true });
  const all = DomUtils.findAll(() => true, children);
  const meta = (name: string) => all.filter(node => node.name === "meta" &&
    (node.attribs.property ?? node.attribs.name ?? "").toLowerCase() === name)
    .map(node => normalize(node.attribs.content ?? "")).filter(Boolean);
  const sourceUrls = [
    ...all.filter(node => node.name === "link" && /\bcanonical\b/iu.test(node.attribs.rel ?? ""))
      .map(node => node.attribs.href ?? ""),
    ...meta("og:url"),
  ];
  if (sourceUrls.some(url => !url || !sourceMatches(url, target.brief.url))) {
    throw new Error("The HTML identifies a different source article.");
  }

  const page = all.some(node => ["head", "html", "body", "main", "nav"].includes(node.name));
  const bodyChildren = all.find(node => node.name === "body")?.children ?? children;
  const articleNodes = outermost(visibleElements(bodyChildren, node => node.name === "article" ||
    node.attribs.role === "article" || /(?:NewsArticle|BlogPosting|\/Article)\b/iu.test(node.attribs.itemtype ?? "")));
  const bodyNodes = outermost(visibleElements(bodyChildren, node => bodyMarker.test(tagMarker(node)) ||
    node.attribs["data-gu-name"] === "body"));
  const mains = visibleElements(bodyChildren, node => node.name === "main" || node.attribs.role === "main");
  const markedBody = bodyNodes.length === 1 ? bodyNodes[0] : undefined;
  const owningArticle = markedBody && articleContaining(markedBody, articleNodes);
  const selectedArticle = owningArticle ?? (!markedBody && articleNodes.length === 1 ? articleNodes[0] : undefined);
  const singleMain = mains.length === 1 && visibleElements(mains[0].children, node => node.name === "h1").length === 1
    ? mains[0] : undefined;
  const scope = selectedArticle ?? singleMain;
  if (bodyNodes.length > 1 || (articleNodes.length > 1 && !(sourceUrls.length && owningArticle))) {
    throw new Error("The HTML contains multiple article sections. Supply a single article.");
  }
  const content = markedBody ?? selectedArticle ?? (sourceUrls.length ? singleMain : undefined);
  if (page && !content) throw new Error("Could not isolate the article in the HTML. Supply only the article or its text.");
  if ([content, scope].some(node => node && node.endIndex !== null && node.endIndex >= input.length)) {
    throw new Error("The article HTML ends inside the article container. Include the full article.");
  }

  const scopedNodes = scope?.children ?? bodyChildren;
  const heading = visibleElements(scopedNodes, node => node.name === "h1" || node.attribs.itemprop === "headline")[0];
  const lead = visibleElements(scopedNodes, node => leadMarker.test(tagMarker(node)) || node.attribs.itemprop === "description")[0];
  const author = visibleElements(scopedNodes, node => bylineMarker.test(tagMarker(node)) ||
    /\bauthor\b/iu.test(node.attribs.rel ?? ""))[0];
  const credits = visibleElements(scopedNodes, node => creditMarker.test(tagMarker(node)));
  const nodeText = (node: Element) => collectBlocks(node.children, new Set()).map(block => block.text).join(" ");
  const title = (heading && nodeText(heading)) || meta("og:title")[0];
  const intro = (lead && nodeText(lead)) || undefined;
  const byline = (author && nodeText(author)) || meta("author")[0];
  const skip = new Set([heading, lead, author].filter((node): node is Element => Boolean(node)));
  const credit = credits.find(node => visibleElements(node.children, child => child.name === "a" && Boolean(child.attribs.href)).length);
  let endCredit: { label: string; url: string } | undefined;
  if (credit) {
    const link = visibleElements(credit.children, child => child.name === "a" && Boolean(child.attribs.href))[0];
    const url = URL.parse(link.attribs.href, target.brief.url);
    const label = nodeText(credit);
    if (label && url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
      endCredit = { label, url: url.href };
      skip.add(credit);
    }
  }

  const blocks = collectBlocks(content?.children ?? scopedNodes, skip);
  return { title, intro, byline, endCredit, blocks };
}

function headerDateMatcher(publishedAt: string) {
  const iso = publishedAt.slice(0, 10);
  const [year, , day] = iso.split("-");
  const date = new Date(publishedAt);
  const month = (length: "short" | "long") => new Intl.DateTimeFormat("en-US", { month: length, timeZone: "UTC" }).format(date);
  const monthName = `(?:${month("long")}|${month("short")}\\.?)`;
  const dayNumber = day.replace(/^0/u, "0?");
  const weekday = "(?:(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\\.?,? )?";
  const time = "(?: (?:at )?\\d{1,2}[.:]\\d{2}(?: (?:[AP]M|[A-Z]{2,5}))?)?";
  const publication = new RegExp(
    `^(?:Published(?: on)?[: ]+)?${weekday}(?:${iso}|${dayNumber} ${monthName} ${year}|${monthName} ${dayNumber},? ${year})${time}$`,
    "iu",
  );
  const calendar = "(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2} [A-Z]{3,9}\\.? \\d{4}|[A-Z]{3,9}\\.? \\d{1,2},? \\d{4})";
  const modification = new RegExp(`^Last modified(?: on)?[: ]+${weekday}${calendar}${time}$`, "iu");
  return (value: string) => publication.test(value) || modification.test(value);
}

function findSourceHeadline(lines: TextLine[], publisherHeadline: string) {
  const key = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const expected = key(publisherHeadline);
  for (let start = 0; start < Math.min(8, lines.length); start++) {
    let text = lines[start].text;
    for (let end = start; end < Math.min(start + 4, lines.length); end++) {
      if (end > start) {
        if (lines[end].index !== lines[end - 1].index + 1) break;
        text += " " + lines[end].text;
      }
      const candidate = key(text);
      if (candidate === expected) return { text, count: end + 1 };
      if (!expected.startsWith(candidate)) break;
    }
    // Keep preceding prose if a later paragraph happens to repeat the headline.
    if (lines[start].text.length > 100 || sentenceEnd.test(lines[start].text)) break;
  }
}

function textBlocks(lines: TextLine[]) {
  const hasBlankSeparators = lines.some((line, index) => index > 0 && line.index > lines[index - 1].index + 1);
  const blocks: Block[] = [];
  for (const [index, line] of lines.entries()) {
    const previous = lines[index - 1];
    if (hasBlankSeparators && previous && line.index === previous.index + 1 &&
        previous.text.length >= 40 && !sentenceEnd.test(previous.text) && /^\p{Ll}/u.test(line.text)) {
      blocks[blocks.length - 1].text += " " + line.text;
    } else {
      blocks.push({ text: line.text, tag: "p" });
    }
  }
  return blocks;
}

function readText(input: string, target: ImportTarget) {
  const lines = input.split(/\r\n?|\n/u).map((text, index) => ({ text: normalize(text), index })).filter(line => line.text);
  const firstLine = lines[0]?.text ?? "";
  const leadingUrl = /^https?:\/\/\S+$/iu.test(firstLine);
  if (leadingUrl && !sourceMatches(firstLine, target.brief.url)) {
    throw new Error("The supplied URL identifies a different source article.");
  }
  if (leadingUrl) lines.shift();
  const isByline = ({ text }: TextLine) => bylinePattern.test(text) || text === target.publisherByline;
  const isHeaderDate = headerDateMatcher(target.brief.publishedAt);
  const verified = findSourceHeadline(lines, target.publisherHeadline);
  const first = lines[0]?.text;
  const authorAfterHeading = lines.slice(1, 3).some(isByline);
  let title = verified?.text;
  if (verified) {
    lines.splice(0, verified.count);
  } else if (first && lines.length > 2 && first.length <= 240 && authorAfterHeading &&
      !isByline(lines[0]) && !boilerplate.test(first) && !truncated.test(first)) {
    title = lines.shift()?.text;
  }
  const bylineIndex = lines.slice(0, title ? 3 : 1).findIndex(isByline);
  const beforeByline = lines.slice(0, Math.max(0, bylineIndex)).filter(line => !isHeaderDate(line.text));
  const byline = bylineIndex >= 0 && beforeByline.length <= 1 ? lines.splice(0, bylineIndex + 1).at(-1)?.text : undefined;
  const intro = title && byline ? beforeByline[0]?.text : undefined;
  if (title || byline) {
    while (lines[0] && isHeaderDate(lines[0].text)) lines.shift();
  }
  return { title, intro, byline, endCredit: undefined, blocks: textBlocks(lines) };
}

export function extractOwnerArticle(value: string, target: ImportTarget) {
  const input = value.trim();
  if (!input || input.includes("\0") || /^https?:\/\/\S+$/iu.test(input)) {
    throw new Error("Supply the full article HTML or text.");
  }
  const isHtml = /<(?:!doctype\s+html|(?:a|article|blockquote|body|div|h[1-6]|head|html|main|p|section)\b)[^>]*>/iu.test(input);
  const { title, intro, byline, endCredit, blocks: extracted } = isHtml ? readHtml(input, target) : readText(input, target);
  const footer = target === importTargets.guardian ? extracted.findIndex(block => guardianFooter.test(block.text)) : -1;
  const blocks = footer >= 0 ? extracted.slice(0, footer) : extracted;
  if (blocks.some(block => truncated.test(block.text))) {
    throw new Error("The article contains a prompt to continue reading. Include the full article.");
  }
  const body = blocks.filter(({ text, tag }) =>
    tag !== "h1" && text !== title && text !== intro && text !== byline && !boilerplate.test(text),
  ).map(block => block.text);
  const articleText = [title, intro, ...body].join("\n");
  if (target.identity.some(pattern => !pattern.test(articleText))) {
    throw new Error("The supplied text does not match the selected story.");
  }

  const final = body.at(-1) ?? "";
  if (body.filter(text => text.length >= 40 && sentenceEnd.test(text)).length < 2 ||
      body.join(" ").length < 220 || !sentenceEnd.test(final) || /(?:\.{3}|…)["'”’»\])]*$/u.test(final)) {
    throw new Error("The article looks incomplete. Include all paragraphs through the ending.");
  }
  return parseStory({
    ...target.brief, kind: "article", title: title || target.publisherHeadline,
    intro: intro || target.editorialIntro, byline, endCredit, body,
  });
}
