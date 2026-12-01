import type { ReviewInput } from "./types";

export const editorialRubricVersion = "dobrovinky-editorial-v2";
// Release scheduling keeps its existing policy as screening advances to v2.
export const releasePolicyVersion = "dobrovinky-editorial-v1";

type SummaryEvidence = Pick<ReviewInput, "flags" | "reasons"> & {
  decision: string; rawDecision: string; stress: number | null; rubricVersion: string;
};

export function needsFullArticle(review: SummaryEvidence) {
  return review.rubricVersion === editorialRubricVersion && review.decision === "hold" &&
    review.rawDecision !== "reject" && review.stress !== null && review.stress <= 2 &&
    review.flags.length === 1 && review.flags[0] === "needs_context" &&
    !review.reasons.includes("core_subject_traumatic");
}

export const CzechEditionNotice = {
  full: "Redakčně zpracovaná česká verze.",
  shortened: "Zkrácená česká verze článku.",
} as const;
