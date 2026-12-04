import { elements, parseHtml, within } from "./html";
import { linkPublisher } from "./sources";

export function savedRedditPublisherLinks(html: string): string[] {
  const posts = elements(parseHtml(html), element =>
    element.name === "shreddit-post" && within(element, parent => parent.name === "shreddit-feed"));

  const links: string[] = [];
  for (const post of posts) {
    const href = post.attribs["content-href"]?.trim();
    if (href && linkPublisher(href)) links.push(href);
  }
  return links;
}
