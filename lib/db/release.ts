import { eligibleReleaseAt, nextReleaseTime, releaseGapMs } from "../feed/release-clock";
import type { Session } from "./connection";
import {
  holdArticle, publishReady, ReleaseCapacityUnavailable, ReleaseEvidenceChanged, SeniorDailyLimitReached, SeniorInterestTooLow,
} from "./publication";
import { expectChange, first, nonempty, num, siteState, str } from "./store";

const mediaRetryMs = 15_000;

async function nextArticle(tx: Session) {
  return first(tx, `SELECT id,revision,policy_version,due_at FROM article
    WHERE state='scheduled' ORDER BY due_at,id LIMIT 1`);
}

export async function hasDueRelease(tx: Session, now: number) {
  const article = await nextArticle(tx);
  if (!article) return false;
  const state = await siteState(tx);
  return eligibleReleaseAt(now, num(article, "due_at"), state.lastReleaseAt) === now;
}

export type ReleaseTick =
  | { status: "waiting"; nextDue: number | null; reason?: "media-capacity" }
  | { status: "held"; articleId: string; reason: string; nextDue: number | null }
  | { status: "released"; id: string; releaseSeq: number; releasedAt: number; nextDue: number | null };

export async function releaseDue(tx: Session, now: number, activePolicy: string): Promise<ReleaseTick> {
  nonempty(activePolicy, "active release policy");
  const article = await nextArticle(tx);
  if (!article) return { status: "waiting", nextDue: null };
  const state = await siteState(tx);
  const due = eligibleReleaseAt(now, num(article, "due_at"), state.lastReleaseAt);
  if (due > now) return { status: "waiting", nextDue: due };
  const articleId = str(article, "id");
  const expectedRevision = num(article, "revision");
  async function nextDue(earliest: number) {
    const pending = await nextArticle(tx);
    return pending ? nextReleaseTime(Math.max(earliest, num(pending, "due_at"))) : null;
  }
  async function hold(reason: string): Promise<ReleaseTick> {
    await holdArticle(tx, { articleId, expectedRevision, reason });
    return { status: "held", articleId, reason, nextDue: await nextDue(now) };
  }
  if (article.policy_version !== activePolicy) return hold("stale-policy");

  try {
    const result = await publishReady(tx, now, { articleId, expectedRevision, policyVersion: activePolicy });
    return { status: "released", ...result, nextDue: await nextDue(now + releaseGapMs) };
  } catch (error) {
    if (error instanceof ReleaseEvidenceChanged) return hold(error.message);
    if (error instanceof SeniorInterestTooLow) return hold("senior-interest");
    if (error instanceof SeniorDailyLimitReached) {
      await expectChange(tx, "UPDATE article SET revision=revision+1,due_at=? WHERE id=? AND revision=?",
        [error.nextDue, articleId, expectedRevision]);
      return { status: "waiting", nextDue: await nextDue(now) };
    }
    // Capacity is a reversible global guard. Leave the article scheduled for a later observation.
    if (error instanceof ReleaseCapacityUnavailable) {
      return { status: "waiting", reason: "media-capacity", nextDue: nextReleaseTime(now + mediaRetryMs) };
    }
    throw error;
  }
}
