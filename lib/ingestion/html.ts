import { DomUtils, parseDocument } from "htmlparser2";

type Document = ReturnType<typeof parseDocument>;
type Node = Document["children"][number];
export type Element = Extract<Node, { attribs: unknown }>;

export function parseHtml(html: string) {
  return parseDocument(html, { withStartIndices: true, withEndIndices: true });
}

export function isElement(node: Node): node is Element {
  return DomUtils.isTag(node);
}

export function elements(root: Document | Element, match: (element: Element) => boolean): Element[] {
  // Iterative traversal keeps hostile nesting off the JavaScript call stack.
  const found: Element[] = [];
  const pending = [...root.children].reverse().map(node => ({ node, depth: 1 }));
  while (pending.length) {
    const { node, depth } = pending.pop()!;
    if (!isElement(node)) continue;
    if (depth > 128 || found.length >= 60_000) throw new Error("HTML structure limit");
    if (match(node)) found.push(node);
    for (let index = node.children.length - 1; index >= 0; index--) {
      pending.push({ node: node.children[index], depth: depth + 1 });
    }
  }
  return found;
}

export function classes(element: Element) {
  return (element.attribs.class ?? "").split(/\s+/);
}

export function hasClass(element: Element, name: string) {
  return classes(element).includes(name);
}

export function within(element: Element, predicate: (parent: Element) => boolean) {
  for (let parent = element.parent; parent && isElement(parent); parent = parent.parent) {
    if (predicate(parent)) return true;
  }
  return false;
}

const activeTags = new Set([
  "aside", "audio", "button", "canvas", "embed", "form", "iframe", "input", "nav", "noscript",
  "object", "script", "select", "style", "svg", "template", "video",
]);

export function visuallyHidden(element: Element) {
  return "hidden" in element.attribs || element.attribs["aria-hidden"] === "true" ||
    /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(element.attribs.style ?? "");
}

export function hidden(element: Element) {
  return activeTags.has(element.name) || visuallyHidden(element);
}

export function whitespace(value: string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
}

const textBreaks = new Set(["br", "p", "div", "li", "tr", "td", "th", "hr", "section"]);
export function plainText(root: Document | Element, excluded = hidden): string {
  const pieces: string[] = [];
  const pending = [...root.children].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "text") pieces.push(node.data);
    if (isElement(node) && !excluded(node)) {
      if (textBreaks.has(node.name)) pieces.push(" ");
      for (let index = node.children.length - 1; index >= 0; index--) pending.push(node.children[index]);
    }
  }
  return whitespace(pieces.join(""));
}

export function safeText(value: string) {
  return plainText(parseHtml(value));
}
