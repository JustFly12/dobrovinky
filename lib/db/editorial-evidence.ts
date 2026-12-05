import type { ReviewInput } from "./types";
import { uploadedLinkSource } from "../ingestion/sources";

export const editorialRubricVersion = "dobrovinky-editorial-v3";
const previousEditorialRubricVersion = "dobrovinky-editorial-v2";
export const uploadedLinkContextVersion = "uploaded-link-context-v1";
export const uploadedLinkNoSummary = "uploaded-link-no-summary";
// The screening rubric and release scheduling have separate versions.
export const releasePolicyVersion = "dobrovinky-editorial-v1";

export function requiresCzechEdition(rubricVersion: string) {
  return rubricVersion === previousEditorialRubricVersion || rubricVersion === editorialRubricVersion;
}

type SummaryEvidence = Pick<ReviewInput, "flags" | "reasons"> & {
  decision: string; rawDecision: string; stress: number | null; rubricVersion: string;
};

export function needsFullArticle(review: SummaryEvidence, sourceId?: string) {
  if (review.decision !== "hold" || review.flags.length !== 1 || review.flags[0] !== "needs_context") return false;
  if (sourceId === uploadedLinkSource.id && review.rubricVersion === uploadedLinkContextVersion) {
    return review.rawDecision === "hold" && review.reasons.length === 1 && review.reasons[0] === uploadedLinkNoSummary;
  }
  return (review.rubricVersion === previousEditorialRubricVersion || review.rubricVersion === editorialRubricVersion) &&
    review.rawDecision !== "reject" &&
    review.stress !== null && review.stress <= 2 && !review.reasons.includes("core_subject_traumatic");
}

export const CzechEditionNotice = {
  full: "Redakčně zpracovaná česká verze.",
  shortened: "Zkrácená česká verze článku.",
} as const;
