import { nextReleaseTime, pragueDay, releaseGapMs, seniorTopic, seniorTopInterest } from "../feed/release-clock";
import type { Session } from "./connection";
import { holdArticle, publishReady, ReleaseCapacityUnavailable, ReleaseEvidenceChanged } from "./publication";
import { expectChange, first, nonempty, num, siteState, str } from "./store";

const policyTag = `(EXISTS (SELECT 1 FROM article_tag t WHERE t.article_id=a.id AND t.tag=?)
  OR EXISTS (SELECT 1 FROM json_each(r.tags) WHERE value=?))`;

async function nextArticle(tx: Session) {
  return first(tx, `SELECT id,revision,policy_version,due_at FROM article
    WHERE state='scheduled' ORDER BY due_at,id LIMIT 1`);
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
  const earliest = Math.max(now, state.lastReleaseAt === null ? now : state.lastReleaseAt + releaseGapMs);
  const due = nextReleaseTime(Math.max(earliest, num(article, "due_at")));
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

  const senior = await first(tx, `SELECT r.interest FROM article a JOIN review r ON r.id=a.full_review_id
    WHERE a.id=? AND ${policyTag}`, [articleId, seniorTopic, seniorTopic]);
  if (senior) {
    if (senior.interest !== seniorTopInterest) return hold("senior-interest");
    const { start, end } = pragueDay(now);
    const used = await first(tx, `SELECT 1 FROM article a JOIN review r ON r.id=a.full_review_id
      WHERE a.released_at>=? AND a.released_at<? AND ${policyTag} LIMIT 1`, [start, end, seniorTopic, seniorTopic]);
    if (used) {
      await expectChange(tx, "UPDATE article SET revision=revision+1,due_at=? WHERE id=? AND revision=?",
        [nextReleaseTime(end), articleId, expectedRevision]);
      return { status: "waiting", nextDue: await nextDue(now) };
    }
  }

  try {
    const result = await publishReady(tx, now, { articleId, expectedRevision, policyVersion: activePolicy });
    return { status: "released", ...result, nextDue: await nextDue(now + releaseGapMs) };
  } catch (error) {
    if (error instanceof ReleaseEvidenceChanged) return hold(error.message);
    // Capacity is a reversible global guard. Leave the article scheduled for a later observation.
    if (error instanceof ReleaseCapacityUnavailable) {
      return { status: "waiting", reason: "media-capacity", nextDue: nextReleaseTime(now + releaseGapMs) };
    }
    throw error;
  }
}
