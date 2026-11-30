import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { extractArticle } from "../../lib/ingestion/article";
import { pilots } from "../../lib/ingestion/sources";
import archived from "./archived-stories.json";
import briefs from "./reddit-briefs.json";
import originals from "./reddit-originals.json";
import { parseStory } from "../../worker/editorial-review/story";

const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

function archivedArticles() {
  return archived.map(record => {
    const pilot = pilots.find(p => p.source.id === record.source);
    if (!pilot) throw new Error("Missing pilot for " + record.source);
    const bytes = readFileSync(resolve(".local/research/html", record.capture));
    if (digest(bytes) !== record.sha256) throw new Error("Capture changed for " + record.url);
    const result = extractArticle(bytes, new URL(record.url), pilot);
    if (result.kind !== "whole") throw new Error("Held article: " + record.url);
    const { headline, language, paragraphs, publishedAt } = result.original;
    const normalized = paragraphs.map(p => p.normalize("NFKC").replace(/\s+/g, " ").trim());
    if (digest(JSON.stringify(normalized)) !== record.paragraphHash) {
      throw new Error("Extracted paragraphs changed for " + record.url);
    }
    return {
      id: "article-" + digest(record.url).slice(0, 24), kind: "article", title: headline,
      url: record.url, publisher: pilot.publisher.name, language, tags: record.tags, body: paragraphs,
      ...(publishedAt ? { publishedAt: new Date(publishedAt).toISOString() } : {}),
    };
  });
}

function redditStories(useOriginals: boolean) {
  return briefs.map(({postId, ...brief}) => {
    const source = {
      ...brief, id: "reddit-" + postId, kind: "brief", language: "en",
      discoveryUrl: "https://www.reddit.com/r/UpliftingNews/comments/" + postId + "/",
    };
    const record = useOriginals && originals.find(item => item.postId === postId);
    if (!record) return source;
    const bytes = readFileSync(resolve(".local/editorial/originals", postId + ".json"));
    if (record.sourceUrl !== source.url || digest(bytes) !== record.recordSha256) {
      throw new Error("Original article record differs from verified input: " + postId);
    }
    const original = JSON.parse(bytes.toString("utf8"));
    const story = {
      ...source, ...original, id: source.id, url: source.url, publisher: source.publisher,
      discoveryUrl: source.discoveryUrl, discoveredAt: source.discoveredAt,
      publishedAt: source.publishedAt, tags: source.tags, language: source.language, kind: "article",
    };
    const parsed = parseStory(story);
    if (!parsed.intro) throw new Error("Missing article introduction: " + postId);
    if (record.kind === "local-original" && (parsed.body.length !== record.paragraphCount ||
        digest(JSON.stringify(parsed.body)) !== record.sourceBodySha256)) {
      throw new Error("Original article body differs from verified paragraphs: " + postId);
    }
    if (record.kind === "publisher-frame" && parsed.hostedArticle?.textSha256 !== record.sourceBodySha256) {
      throw new Error("Publisher frame differs from verified source: " + postId);
    }
    return story;
  });
}

// Keep the existing queue order and stable article IDs when a brief is replaced.
const [mode, outputPath, ...extra] = process.argv.slice(2);
if (!["--with-archive", "--briefs-only"].includes(mode) || !outputPath || extra.length) {
  throw new Error("Usage: node --import tsx scripts/editorial/prepare.ts --with-archive|--briefs-only <new-output-file>");
}
const articles = mode === "--with-archive" ? archivedArticles() : [];
const reddit = redditStories(mode === "--with-archive");
const stories = [];
for (let i = 0; i < Math.max(reddit.length, articles.length); i++) {
  if (reddit[i]) stories.push(reddit[i]);
  if (articles[i]) stories.push(articles[i]);
}
if (new Set(stories.map(item => item.url)).size !== stories.length) throw new Error("Duplicate publisher URL");
mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });
writeFileSync(outputPath, JSON.stringify(stories, null, 2) + "\n", {flag: "wx", mode: 0o600});
const briefCount = reddit.filter(story => story.kind === "brief").length;
console.log("Prepared %d full articles and %d review briefs.", stories.length - briefCount, briefCount);
