import { readFile } from "node:fs/promises";
import { computeEditionEvidenceDigest } from "../../lib/db/publication";
import { digest } from "../../lib/db/store";
import type { ReviewArtifact } from "../../scripts/editorial/review-one";
import { parseStory, type Story } from "./story";

// The original corpus stays available for calibration. A passing edition supplies
// a new rateable snapshot only for the matching publisher story.
export async function withReviewEdition(stories: Story[], filename: string): Promise<Story[]> {
  try {
    const artifact: ReviewArtifact = JSON.parse(await readFile(filename, "utf8"));
    return applyEdition(stories, artifact);
  } catch {
    // An unavailable or malformed optional draft must not interrupt the rating feed.
    return stories;
  }
}

function applyEdition(stories: Story[], artifact: ReviewArtifact): Story[] {
  if (artifact?.schemaVersion !== 2 || artifact.status !== "pass" || artifact.full?.review?.decision !== "pass") return stories;
  const { czech, original, sourceUrl } = artifact;
  if (!original || czech?.language !== "cs" || czech.deterministicFidelity !== "pass" ||
      czech.semanticFidelity !== "pass" || czech.fullReviewId !== artifact.full.review.id ||
      czech.extractionDigest !== digest([artifact.captureSha256, original]) ||
      !artifact.receipts?.some(receipt => receipt.purpose === "fidelity" && receipt.usageId === czech.fidelityUsageId) ||
      czech.fidelityDigest !== computeEditionEvidenceDigest(czech)) return stories;

  return stories.map(story => {
    if (story.url !== sourceUrl || story.kind !== "article" || story.language !== original.language ||
        story.intro !== original.perex || story.title !== original.headline) return story;
    // The local reading copy can interleave captions and a publisher footer.
    // Every reviewed prose paragraph must still occur in its original order.
    let index = 0;
    for (const paragraph of story.body) {
      if (paragraph === original.paragraphs[index]) index++;
    }
    if (!index || index !== original.paragraphs.length) return story;
    return parseStory({
      id: story.id, kind: story.kind, url: story.url, publisher: story.publisher,
      publishedAt: story.publishedAt, discoveredAt: story.discoveredAt, discoveryUrl: story.discoveryUrl,
      byline: ["České zpracování pro Dobrovinky", story.byline && "Původní text " + story.byline].filter(Boolean).join(" · "),
      title: czech.headline, intro: czech.perex, body: czech.paragraphs, language: czech.language, tags: story.tags,
    });
  });
}
