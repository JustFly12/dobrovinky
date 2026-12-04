import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { connect, type Row } from "../../lib/db/connection";
import type { DatabaseTarget } from "../../lib/db/types";

export class ActivityArgumentsError extends Error {}
const usage = "ingestion-activity requires --file FILE or --hosted [--since ISO] [--limit N (1–1000)]";
const snapshot = "(SELECT at FROM clock)";
const noCall = { status: "no-call", confirmedMicroUsd: 0 };
const reasonCodes = new Set([
  "adapter-unavailable", "article-canonical", "article-extractor-error", "article-fetch-consumed", "article-fetch-error",
  "article-fetch-interrupted", "article-language", "article-media-metadata", "article-metadata", "article-route",
  "article-structure", "article-template", "article-too-short", "article-variant", "byte-limit", "cluster-already-selected", "contaminated",
  "discovery-category", "discovery-image-route", "discovery-keyword", "discovery-nonarticle",
  "discovery-publisher-disabled", "discovery-route", "discovery-similarity-ambiguous", "dns-address",
  "dns-unavailable", "editorial-preparation-failed", "editorial-review-context-changed",
  "editorial-screening-failed", "editorial-uncertain", "encoding", "feed-item-limit", "feed-malformed",
  "full-hold", "full-reject", "html-encoding", "image-original-unavailable", "image-review-unavailable",
  "image-storage-or-commit-held", "incomplete", "ingestion-cycle-failed", "ingestion-store", "ingestion-work-failed",
  "media-capacity", "mime", "news-cycle-interrupted", "no-suitable-image", "origin-backoff", "origin-delay",
  "partial-extraction", "paywall", "prefilter",
  "publication-tick-failed", "publisher-off", "reddit-api-redirect", "reddit-listing-format",
  "reddit-oauth-config", "reddit-oauth-token", "redirect-limit", "robots-denied", "robots-unavailable",
  "route-denied", "senior-interest", "source-off", "stale-policy", "summary-hold", "summary-needs-full-text",
  "summary-reject", "timeout", "transport", "url-invalid",
]);
const purposes = new Set(["summary", "full", "image", "translation", "fidelity", "joke"]);

function reason(value: unknown) {
  if (value === null) return null;
  return typeof value === "string" && (reasonCodes.has(value) || /^http-[1-5]\d\d$/.test(value))
    ? value : "details-omitted";
}

function identifier(value: unknown) {
  if (typeof value !== "string") return null;
  // Preserve ordinary operational IDs. Replace arbitrary strings with stable joinable references.
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value) && !/^(sk[-_]|(proj|key|token|secret|bearer)[-_])/i.test(value)) {
    return value;
  }
  return "sha256:" + createHash("sha256").update(value).digest("hex");
}

function timestamp(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 8_640_000_000_000_000
    ? new Date(value).toISOString() : null;
}

function formatEvent(row: Row) {
  const details = JSON.parse(String(row.details)) as Record<string, unknown>;
  for (const [key, value] of Object.entries(details)) {
    if (key.endsWith("Id") || key === "job") details[key] = identifier(value);
    else if (key.endsWith("At")) details[key] = timestamp(value);
    else if (key.startsWith("modelReportedImage")) details[key] = value === null ? null : value === "true";
  }
  if ("reason" in details) details.reason = reason(details.reason);
  if ("purpose" in details && !purposes.has(String(details.purpose))) details.purpose = "other";
  if ("model" in details) {
    // Deployed model names may contain dots. Arbitrary labels and credential-shaped values use opaque references.
    const model = details.model;
    details.model = typeof model === "string" && /^gpt-[A-Za-z0-9][A-Za-z0-9._-]{0,115}$/.test(model)
      ? model : identifier(model);
  }
  if ("period" in details && !/^\d{4}-\d{2}$/.test(String(details.period))) details.period = identifier(details.period);
  if ("chargedDay" in details && !/^\d{4}-\d{2}-\d{2}$/.test(String(details.chargedDay))) details.chargedDay = null;
  if (row.cost_status !== null) {
    details.openAi = row.cost_status === "no-call" ? noCall : {
      status: row.cost_status,
      confirmedMicroUsd: row.cost_status === "confirmed" ? row.confirmed : null,
      ...(row.bound === null ? {} : { reservationBoundMicroUsd: row.bound }),
    };
  }
  return { kind: row.kind, at: timestamp(row.at), timeBasis: row.time_basis, ...details };
}

interface Receipt {
  kind: string;
  source: string;
  at: string;
  key: string;
  details: Record<string, string>;
  snapshotWhen?: string;
  cost?: { status: string; confirmed?: string; bound?: string };
}

// These are static SQL expressions. All operator-supplied values are bound to the query.
function receiptSql(receipt: Receipt, order: number) {
  const basis = receipt.snapshotWhen ? "CASE WHEN " + receipt.snapshotWhen + " THEN 'snapshot' ELSE 'recorded' END" : "'recorded'";
  const fields = Object.entries(receipt.details).map(([field, expression]) => "'" + field + "', " + expression);
  return `SELECT '${receipt.kind}' AS kind, ${receipt.at} AS at, ${basis} AS time_basis,
    ${order} AS phase, ${receipt.key} AS tie_key, json_object(${fields.join(", ")}) AS details,
    ${receipt.cost?.status ?? "NULL"} AS cost_status, ${receipt.cost?.confirmed ?? "NULL"} AS confirmed,
    ${receipt.cost?.bound ?? "NULL"} AS bound FROM ${receipt.source}`;
}

const free = { status: "'no-call'" };
const jobDetails = { job: "job", dueAt: "due_at" };
const fetchDetails = { fetchId: "id", itemId: "item_id" };
const modelDetails = {
  usageId: "u.request_id", logicalWorkId: "u.logical_work_id", purpose: "u.purpose", model: "u.model",
  reviewId: "r.id", itemId: "r.item_id", jokeId: "r.joke_id",
};
const modelSource = "llm_usage u LEFT JOIN review r ON r.usage_id=u.request_id";
function reportedImageFlag(field: "safe" | "relevant" | "credited") {
  const type = `json_type(m.response_json, '$.${field}')`;
  return `CASE WHEN u.purpose='image' AND ${type} IN ('true','false') THEN ${type} END`;
}
const mediaDetails = { operationId: "id", action: "kind", period: "period", operationClass: "class", bytes: "bytes", recovery: "recovery" };
const extractionIsDated = `i.fetched_at IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM extraction other WHERE other.item_id=e.item_id AND other.id<>e.id)`;
const receipts: Receipt[] = [
  { kind: "job-started", source: "job_run", at: "started_at", key: "json_array(job,due_at)", details: jobDetails },
  { kind: "poll-last-success", source: "poll_state WHERE failures>0", at: "last_success_at", key: "source_id",
    details: { sourceId: "source_id", outcome: "'success'" }, cost: free },
  { kind: "poll-latest-attempt", source: "poll_state", at: "last_attempt_at", key: "source_id",
    details: { sourceId: "source_id", outcome: "CASE WHEN failures>0 THEN 'failure' ELSE 'success' END",
      failures: "failures", reason: "nullif(last_error,'origin-delay')" }, cost: free },
  { kind: "item-observed", source: "source_item", at: "observed_at", key: "id",
    details: { itemId: "id", sourceId: "source_id", publisherId: "publisher_id", clusterId: "cluster_id",
      publisherPublishedAt: "published_at", observation: "'stored-discovery-observation'" }, cost: free },
  { kind: "fetch-started", source: "article_fetch", at: "started_at", key: "id", details: fetchDetails, cost: free },
  { kind: "fetch-finished", source: "article_fetch", at: "finished_at", key: "id",
    details: { ...fetchDetails, status: "status", reason: "reason" }, cost: free },
  { kind: "extraction", source: "extraction e JOIN source_item i ON i.id=e.item_id",
    at: `CASE WHEN ${extractionIsDated} THEN i.fetched_at ELSE ${snapshot} END`,
    snapshotWhen: "NOT (" + extractionIsDated + ")", key: "e.id",
    details: { extractionId: "e.id", itemId: "e.item_id", fetchId: "e.fetch_attempt_id",
      outcome: "e.outcome", publisherPublishedAt: "e.published_at" }, cost: free },
  { kind: "media-quota-observed", source: "quota_window", at: "measured_at", key: "period",
    details: { service: "service", period: "period", validUntilAt: "valid_until", measuredBytes: "measured_bytes",
      classAUsedBound: "observed_a", classBUsedBound: "observed_b" }, cost: free },
  { kind: "media-operation-reserved", source: "object_operation", at: "created_at", key: "id",
    details: mediaDetails, cost: free },
  { kind: "media-operation-settled", source: "object_operation", at: "settled_at", key: "id",
    details: { ...mediaDetails, status: "status" }, cost: free },
  { kind: "model-reserved", source: modelSource, at: "u.reserved_at", key: "u.request_id",
    details: modelDetails, cost: { status: "'reserved'", bound: "u.bound" } },
  { kind: "model-settled",
    source: modelSource + " LEFT JOIN editorial_model_result m ON m.usage_id=u.request_id WHERE u.status='confirmed'",
    at: "u.settled_at", key: "u.request_id",
    details: { ...modelDetails, chargedDay: "u.charged_day", inputTokens: "u.actual_input",
      cachedTokens: "u.actual_cached", outputTokens: "u.actual_output", otherBillableUnits: "u.actual_other",
      modelReportedDecision: `CASE WHEN u.purpose IN ('summary','full','fidelity')
        AND json_extract(m.response_json,'$.decision') IN ('publish','reject','uncertain','pass','hold')
        THEN json_extract(m.response_json,'$.decision') END`,
      modelReportedImageSafe: reportedImageFlag("safe"), modelReportedImageRelevant: reportedImageFlag("relevant"),
      modelReportedImageCredited: reportedImageFlag("credited") },
    cost: { status: "'confirmed'", confirmed: "u.actual_cost" } },
  { kind: "article-released", source: "article a LEFT JOIN public_article p ON p.id=a.id",
    at: "a.released_at", key: "a.id", details: { articleId: "a.id", itemId: "a.item_id", imageId: "a.image_id",
      releaseSequence: "a.release_seq", publicSlug: "p.slug", publicHeadline: "substr(p.headline,1,160)" }, cost: free },
  { kind: "operator-withdrawal", source: "admin_action", at: "occurred_at", key: "request_id",
    details: { requestId: "request_id", targetKind: "target_kind", targetId: "target_id",
      affectedArticles: "CASE WHEN json_type(receipt,'$.affectedArticles')='integer' THEN json_extract(receipt,'$.affectedArticles') END",
      eventId: "json_extract(receipt,'$.eventId')" }, cost: free },
  { kind: "article-withdrawn", source: "article", at: "withdrawn_at", key: "id",
    details: { articleId: "id", itemId: "item_id" }, cost: free },
  { kind: "projection-change", source: `refresh_event f LEFT JOIN article a ON f.kind='release'
      AND json_array_length(f.slugs)=1 AND a.slug=json_extract(f.slugs,'$[0]') AND a.released_at=f.created_at`,
    at: "f.created_at", key: "f.id",
    details: { eventId: "f.id", action: "f.kind", revision: "f.revision", articleId: "a.id", itemId: "a.item_id" }, cost: free },
  { kind: "projection-acknowledged", source: "refresh_event", at: "acknowledged_at", key: "id",
    details: { eventId: "id", action: "kind", revision: "revision", attempts: "attempts" }, cost: free },
  { kind: "job-finished", source: "job_run", at: "finished_at", key: "json_array(job,due_at)",
    details: { ...jobDetails, outcome: "outcome", reason: "reason", itemCount: "item_count", retryAt: "retry_at" } },
  { kind: "poll-pacing-status", source: "poll_state WHERE last_error='origin-delay'",
    at: snapshot, snapshotWhen: "1", key: "source_id",
    details: { sourceId: "source_id", reason: "last_error", nextDueAt: "next_due_at" } },
  { kind: "review", source: "review", at: snapshot, snapshotWhen: "1", key: "id",
    details: { reviewId: "id", itemId: "item_id", jokeId: "joke_id", usageId: "usage_id", stage: "stage",
      decision: "decision", rawDecision: "raw_decision", imageDecision: "image_decision", attempt: "attempt", model: "model" },
    cost: { status: `CASE WHEN usage_id IS NOT NULL THEN 'linked-attempt'
      WHEN model='local-upload-intake' THEN 'no-call' ELSE 'unlinked' END` } },
  { kind: "image-selection", source: "editorial_image_selection", at: snapshot, snapshotWhen: "1",
    key: "json_array(item_id,extraction_digest,category_id)",
    details: { itemId: "item_id", imageId: "image_id", reviewId: "review_id", categoryId: "category_id" } },
  { kind: "edition", source: "czech_edition e JOIN article a ON a.id=e.article_id", at: snapshot, snapshotWhen: "1", key: "e.id",
    details: { editionId: "e.id", articleId: "a.id", itemId: "a.item_id", scope: "e.scope",
      usageId: "e.fidelity_usage_id", fullReviewId: "e.full_review_id" } },
  { kind: "article-status", source: "article WHERE state IN ('held','scheduled')", at: snapshot, snapshotWhen: "1", key: "id",
    details: { articleId: "id", itemId: "item_id", state: "state", reason: "reason", dueAt: "due_at" } },
  { kind: "media-operation-status", source: "object_operation WHERE status='unknown' AND settled_at IS NULL",
    at: snapshot, snapshotWhen: "1", key: "id", details: { ...mediaDetails, status: "status" }, cost: free },
  { kind: "item-status", source: "source_item WHERE stage IN ('held','rejected','blocked')",
    at: snapshot, snapshotWhen: "1", key: "json_array(printf('%019d',observed_at),id)",
    details: { itemId: "id", sourceId: "source_id", stage: "stage", reason: "reason",
      observedAt: "observed_at", nextEligibleAt: "next_eligible_at" } },
  { kind: "model-status", source: modelSource + " WHERE u.status<>'confirmed' OR u.settled_at IS NULL",
    at: snapshot, snapshotWhen: "1", key: "u.request_id", details: modelDetails,
    cost: { status: "u.status", bound: "CASE WHEN u.status<>'confirmed' THEN u.bound END", confirmed: "u.actual_cost" } },
];

const query = `WITH clock(at) AS (VALUES (?)), events AS (${receipts.map(receiptSql).join("\nUNION ALL\n")}),
  recent AS (
    SELECT * FROM events WHERE time_basis='recorded' AND at BETWEEN ? AND (SELECT at FROM clock)
    ORDER BY at DESC, phase DESC, tie_key COLLATE BINARY DESC LIMIT ?
  ), snapshots AS (
    SELECT * FROM events WHERE time_basis='snapshot' AND at>=?
    ORDER BY phase DESC, tie_key COLLATE BINARY DESC LIMIT ?
  )
  SELECT * FROM recent UNION ALL SELECT * FROM snapshots
  ORDER BY at DESC, phase DESC, tie_key COLLATE BINARY DESC`;

async function readActivity(target: DatabaseTarget, since: number | null, limit: number) {
  const db = connect(target, "reader");
  try {
    return await db.read(async tx => {
      const now = Date.now();
      const lower = since ?? 0;
      const rows = await tx.query(query, [now, lower, limit + 1, lower, limit + 1]);
      const recorded = rows.filter(row => row.time_basis === "recorded");
      const current = rows.filter(row => row.time_basis === "snapshot");
      return {
        asOf: timestamp(now), since: timestamp(since), limit, truncated: recorded.length > limit,
        openAiCostUnit: "micro-USD",
        events: recorded.slice(0, limit).reverse().map(formatEvent),
        snapshots: { limit, truncated: current.length > limit, events: current.slice(0, limit).map(formatEvent) },
      };
    });
  } finally { db.close(); }
}

function parseSince(value: string) {
  const match = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || match[0] !== value) throw new ActivityArgumentsError(usage);
  const at = Date.parse(value);
  const day = Date.parse(match[1] + "T00:00:00Z");
  if (!Number.isFinite(at) || !Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) {
    throw new ActivityArgumentsError(usage);
  }
  return at;
}

export async function runActivityCli(args: string[]) {
  let options;
  try {
    options = parseArgs({ args, options: {
      file: { type: "string" }, hosted: { type: "boolean" }, since: { type: "string" }, limit: { type: "string" },
    } }).values;
  } catch {
    throw new ActivityArgumentsError(usage);
  }
  const { file, hosted, since, limit = "200" } = options;
  if ((hosted ? file !== undefined : !file?.trim()) || !/^[1-9]\d{0,3}$/.test(limit) || Number(limit) > 1000) {
    throw new ActivityArgumentsError(usage);
  }
  const from = since === undefined ? null : parseSince(since);
  if (hosted) {
    const { DOBROVINKY_WRITER_PRIMARY_URL: primaryUrl, DOBROVINKY_WRITER_TOKEN: token } = process.env;
    if (!primaryUrl || !token || !/^[\x21-\x7e]+$/.test(token)) {
      throw new ActivityArgumentsError("ingestion-activity requires configured trusted worker database access for --hosted");
    }
    return readActivity({ kind: "hosted", primaryUrl, token }, from, Number(limit));
  }
  return readActivity({ kind: "local", filename: file! }, from, Number(limit));
}
