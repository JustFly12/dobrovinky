import type { Rating } from "./ratings";
import type { Story } from "./story";

const model = "owner-taste-neighbors-v1";
const stopWords = new Set("about after again also another before being could every first from have into just more most only other over said some than that their them then there these they this those through under very were what when where which while will with would your".split(" "));

function tags(story: Story) {
  return new Set(story.tags.map(tag => tag.normalize("NFKC").toLowerCase()));
}

function terms(story: Story) {
  return new Set(
    (story.title.normalize("NFKC").toLowerCase().match(/[\p{L}]{4,}/gu) ?? [])
      .filter(word => !stopWords.has(word)),
  );
}

function sourceKey(url: string) {
  const value = new URL(url);
  value.hash = "";
  return value.href;
}

function example(rating: Rating) {
  const { discoveryUrl, publishedAt, discoveredAt } = rating.story;
  return {
    revision: rating.revision, storyId: rating.story.id, contentHash: rating.story.contentHash,
    title: rating.story.title, url: rating.story.url, score: rating.score, reason: rating.reason,
    ...(discoveryUrl ? { discoveryUrl } : {}), ...(publishedAt ? { publishedAt } : {}),
    ...(discoveredAt ? { discoveredAt } : {}),
  };
}

function signals(labels: Rating[]) {
  const grouped = new Map<string, Rating[]>();
  for (const rating of labels) {
    for (const tag of tags(rating.story)) {
      const group = grouped.get(tag) ?? [];
      group.push(rating);
      grouped.set(tag, group);
    }
  }
  return [...grouped].flatMap(([tag, ratings]) => {
    const high = ratings.filter(rating => rating.score >= 4).length;
    const low = ratings.filter(rating => rating.score <= 1).length;
    const support = Math.max(high, low);
    if (support < 2 || 3 * support < 2 * ratings.length) return [];
    return [{
      tag, direction: high > low ? "high" as const : "low" as const,
      support, total: ratings.length, evidence: ratings.map(example),
    }];
  }).sort((a, b) => b.support - a.support || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

export function buildProfile(revisions: readonly Rating[]) {
  const seenIds = new Set<string>();
  const seenSources = new Set<string>();
  const labels: Rating[] = [];
  const histogram = [0, 0, 0, 0, 0, 0];
  const newestFirst = [...revisions].sort((a, b) => b.revision - a.revision);
  for (const rating of newestFirst) {
    if (rating.actor !== "owner" || rating.story.hostedArticle) continue;
    const source = sourceKey(rating.story.url);
    if (seenIds.has(rating.story.id)) continue;
    seenIds.add(rating.story.id);
    if (seenSources.has(source)) continue;
    seenSources.add(source);
    labels.push(rating);
    histogram[rating.score]++;
  }
  return {
    schemaVersion: 1,
    method: model,
    labelCount: labels.length,
    revisionCount: revisions.length,
    histogram,
    tagSignals: signals(labels),
    labels,
    revisions: [...newestFirst].reverse(),
  };
}

export type TasteProfile = ReturnType<typeof buildProfile>;

export function scoreStory(profile: TasteProfile, story: Story) {
  const targetTags = tags(story);
  const targetTerms = terms(story);
  const source = sourceKey(story.url);
  const evidence = profile.labels.flatMap((rating) => {
    if (rating.story.id === story.id || sourceKey(rating.story.url) === source) return [];
    const sharedTags = [...tags(rating.story)].filter(tag => targetTags.has(tag)).sort();
    const sharedTerms = [...terms(rating.story)].filter(term => targetTerms.has(term)).sort();
    if (sharedTags.length === 0 && sharedTerms.length < 2) return [];
    const weight = Math.min(3, sharedTags.length) * 3 + Math.min(3, sharedTerms.length);
    return [{ ...example(rating), sharedTags, sharedTerms, weight }];
  }).sort((a, b) => b.weight - a.weight || b.revision - a.revision).slice(0, 8);

  const status = profile.labelCount === 0 ? "no_ratings"
    : evidence.length === 0 ? "no_overlap"
    : evidence.length < 3 ? "sparse_evidence"
    : "estimated";
  const estimate = status === "estimated"
    ? Math.round(10 * evidence.reduce((sum, row) => sum + row.weight * row.score, 0)
        / evidence.reduce((sum, row) => sum + row.weight, 0)) / 10
    : null;
  return {
    schemaVersion: 1, method: model, status, estimate, availableLabels: profile.labelCount,
    storyId: story.id, contentHash: story.contentHash, evidence,
  };
}

export type TasteEstimate = ReturnType<typeof scoreStory>;
