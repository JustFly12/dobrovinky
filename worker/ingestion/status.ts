import { parseArgs } from "node:util";
import { getCostBalance } from "../../lib/db/accounting";
import { connect, type Value } from "../../lib/db/connection";
import { first } from "../../lib/db/store";
import { pragueDay } from "../../lib/feed/release-clock";

function timestamp(value: Value) {
  return typeof value === "number" ? new Date(value).toISOString() : null;
}

function reasonCode(value: Value) {
  if (value === null) return null;
  return typeof value === "string" && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value) &&
    value.length <= 64 && !value.startsWith("sk-") ? value : "details-omitted";
}

async function readStatus(filename: string, now: number) {
  const db = connect({ kind: "local", filename }, "reader");
  try {
    return await db.read(async tx => {
      const jobs = (await tx.query(`WITH runs AS (
        SELECT job,due_at,started_at,finished_at,outcome,reason,retry_at,item_count,
          row_number() OVER (PARTITION BY job ORDER BY started_at DESC,token DESC) AS latest,
          max(CASE WHEN outcome='success' THEN finished_at END) OVER (PARTITION BY job) AS last_success_at
        FROM job_run
      )
      SELECT job,due_at,started_at,finished_at,outcome,reason,retry_at,item_count,last_success_at
      FROM runs WHERE latest=1 ORDER BY job`)).map(row => ({
        job: row.job, outcome: row.outcome, reason: reasonCode(row.reason), itemCount: row.item_count,
        dueAt: timestamp(row.due_at), startedAt: timestamp(row.started_at), finishedAt: timestamp(row.finished_at),
        lastSuccessAt: timestamp(row.last_success_at), retryAt: timestamp(row.retry_at),
      }));

      const sources = (await tx.query(`SELECT s.id,s.enabled,p.last_attempt_at,p.last_success_at,
        p.next_due_at,coalesce(p.failures,0) AS failures,p.last_error
        FROM source s LEFT JOIN poll_state p ON p.source_id=s.id
        WHERE s.kind IN ('news','link') ORDER BY s.id`)).map(row => ({
        sourceId: row.id, enabled: row.enabled === 1, failures: row.failures, reason: reasonCode(row.last_error),
        lastAttemptAt: timestamp(row.last_attempt_at), lastSuccessAt: timestamp(row.last_success_at),
        nextDueAt: row.next_due_at === 0 ? null : timestamp(row.next_due_at),
      }));

      const { start, end } = pragueDay(now);
      const releases = await first(tx, "SELECT count(*) AS count FROM article WHERE released_at>=? AND released_at<?", [start, end]);
      const groups = await tx.query(`SELECT stage,reason,count(*) AS count FROM source_item
        WHERE stage IN ('held','rejected') GROUP BY stage,reason ORDER BY stage,reason`);
      const byReason = new Map<string, { stage: Value; reason: string | null; count: number }>();
      for (const row of groups) {
        const reason = reasonCode(row.reason);
        const key = JSON.stringify([row.stage, reason]);
        const count = Number(row.count) + (byReason.get(key)?.count ?? 0);
        byReason.set(key, { stage: row.stage, reason, count });
      }

      const asOf = new Date(now).toISOString();
      const day = await getCostBalance(tx, asOf.slice(0, 10));
      const month = await getCostBalance(tx, asOf.slice(0, 7));
      return {
        asOf, jobs, sources,
        articles: { publishedToday: releases?.count ?? 0, byReason: [...byReason.values()] },
        budget: {
          unit: "micro-USD",
          day: { ...day, remaining: Math.max(0, day.limit - day.confirmed - day.reserved) },
          month: { ...month, remaining: Math.max(0, month.limit - month.confirmed - month.reserved) },
        },
      };
    });
  } finally { db.close(); }
}

export async function runStatusCli(args: string[]) {
  const usage = "ingestion-status requires --file FILE";
  let filename: string | undefined;
  try {
    const { values } = parseArgs({ args, options: { file: { type: "string" } } });
    filename = values.file;
  } catch {
    throw new Error(usage);
  }
  if (!filename?.trim()) throw new Error(usage);
  return readStatus(filename, Date.now());
}
