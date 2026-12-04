import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { connect } from "../../lib/db/connection";
import { createMigrator } from "../../lib/db/migrator";
import { fixtureTime } from "../../scripts/test/mobile-fixture";
import { publishedFixture } from "../../scripts/test/published-fixture";
import { runActivityCli } from "../../worker/ingestion/activity";

function activity(args: string[]) {
  const { PATH, SystemRoot } = process.env;
  return spawnSync(process.execPath, ["--import", "tsx", "worker/index.mjs", "ingestion-activity", ...args], {
    env: { PATH, SystemRoot, NODE_ENV: "test" }, encoding: "utf8", timeout: 5000,
  });
}

it("joins durable activity, decisions and accounting receipts in a redacted chronological stream", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-activity-"));
  const filename = join(dir, "fixture.sqlite");
  let now = fixtureTime;
  const target = { kind: "local" as const, filename };
  try {
    const migrator = createMigrator(target, () => now);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const fixture = await publishedFixture(filename, join(dir, "media"), () => now);
    try {
      const { writer, fence } = fixture;
      const { headline, slug } = await fixture.schedule("released-fixture", "news-one");
      const digest = "a".repeat(64);
      await writer.commitPoll(fence, { sourceId: "news-two", expectedWatermark: 0, nextDueAt: now + 900_000, result: {
        kind: "items", etag: "private-etag", items: [{
          id: "held-fixture", publisherId: "p", canonicalUrl: "https://publisher.example.org/hidden",
          headline: "Private candidate headline", language: "en", observedAt: now, publishedAt: now - 60_000, contentDigest: digest,
          cluster: { id: "held-cluster", fingerprint: digest, headlineTokens: "private words" },
          prefilter: { decision: "hold", reason: "discovery-category" },
        }, {
          id: "rejected-fixture", publisherId: "p", canonicalUrl: "https://publisher.example.org/hidden-other",
          headline: "Private candidate headline", language: "en", observedAt: now, contentDigest: digest,
          cluster: { id: "rejected-cluster", fingerprint: "b".repeat(64), headlineTokens: "private words" },
          prefilter: { decision: "reject", reason: "private-slug-note" },
        }],
      } });
      now += 1_000;
      await writer.commitPoll(fence, { sourceId: "news-two", expectedWatermark: 1, nextDueAt: now + 900_000,
        result: { kind: "failure", reason: "feed-malformed" } });

      const day = "2026-11-29";
      for (const [requestId, purpose] of [["different-summary-usage", "summary"], ["different-image-usage", "image"],
        ["rejected-image-usage", "image"],
        ["uncertain-usage", "translation"], ["outstanding-usage", "fidelity"]]) {
        await writer.reserveUsage(fence, { requestId, logicalWorkId: "work-" + requestId, purpose, model: "fixture-model",
          priceVersion: "fixture", maxInputTokens: 10, maxOutputTokens: 10, otherBillableUnits: 0,
          boundMicroUsd: 99, possibleChargedDays: [day] });
      }
      now += 1_000;
      const settledAt = new Date(now).toISOString();
      const confirmation = { kind: "confirmed" as const, chargedDay: day, inputTokens: 7, cachedTokens: 1,
        outputTokens: 4, actualOtherBillableUnits: 0, actualMicroUsd: 37, evidence: "private-provider-response" };
      await writer.confirmEditorialResult(fence, "different-summary-usage", digest,
        { private: "private-model-output" }, confirmation);
      await writer.settleUsage(fence, "different-image-usage", { ...confirmation, actualMicroUsd: 23 });
      await writer.confirmEditorialResult(fence, "rejected-image-usage", digest,
        { safe: false, relevant: true, credited: false, alt: "Private rejected-image alt" },
        { ...confirmation, actualMicroUsd: 18 });
      await writer.settleUsage(fence, "uncertain-usage", { kind: "unknown" });
      const sql = connect(target, "writer");
      try {
        await sql.write(async tx => {
          await tx.run("UPDATE review SET usage_id=? WHERE id=?", ["different-summary-usage", "summary-released-fixture"]);
          await tx.run("UPDATE review SET usage_id=? WHERE id=?", ["different-image-usage", "photo-released-fixture"]);
        });
      } finally { sql.close(); }
      await writer.publishReady(fence, { articleId: "released-fixture", expectedRevision: 1, policyVersion: "fixture" });
      const visible = await runActivityCli(["--file", filename]);
      expect(visible.events).toContainEqual(expect.objectContaining({
        kind: "article-released", articleId: "released-fixture", publicSlug: slug, publicHeadline: headline,
      }));
      now += 1_000;
      const withdrawal = await writer.withdraw(fence, { requestId: "operator-withdrawal", actor: "private-actor",
        targetKind: "article", targetId: "released-fixture", reason: "Private reason https://fixture.invalid/?token=hidden" });
      await writer.finishClaim(fence, "success", 1);

      const walBefore = readFileSync(filename + "-wal");
      const dbBefore = readFileSync(filename);
      chmodSync(filename, 0o400);
      let result;
      try { result = activity(["--file", filename]); } finally { chmodSync(filename, 0o600); }
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(filename + "-wal")).toEqual(walBefore);
      expect(readFileSync(filename)).toEqual(dbBefore);
      expect(result.stdout).not.toMatch(/https:\/\/|private-|Private |Original released|First complete paragraph|offline\//i);
      const report = JSON.parse(result.stdout);
      expect(report.openAiCostUnit).toBe("micro-USD");
      const times: string[] = report.events.map(({ at }: { at: string }) => at);
      expect(times).toEqual([...times].sort());
      const events = [...report.events, ...report.snapshots.events];
      expect(events.find(event => event.kind === "job-started")).not.toHaveProperty("runToken");
      expect(events).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "job-finished", job: "offline-fixture", outcome: "success" }),
        expect.objectContaining({ kind: "poll-latest-attempt", sourceId: "news-two", outcome: "failure", reason: "feed-malformed" }),
        expect.objectContaining({ kind: "poll-last-success", sourceId: "news-two", at: new Date(fixtureTime).toISOString() }),
        expect.objectContaining({ kind: "item-observed", itemId: "held-fixture", publisherPublishedAt: "2026-11-29T11:59:00.000Z",
          at: "2026-11-29T12:00:00.000Z", openAi: { status: "no-call", confirmedMicroUsd: 0 } }),
        expect.objectContaining({ kind: "item-status", itemId: "held-fixture", stage: "held",
          reason: "discovery-category", timeBasis: "snapshot", at: report.asOf }),
        expect.objectContaining({ kind: "item-status", itemId: "rejected-fixture", stage: "rejected", reason: "details-omitted" }),
        expect.objectContaining({ kind: "fetch-finished", itemId: "released-fixture", status: "received" }),
        expect.objectContaining({ kind: "extraction", itemId: "released-fixture", outcome: "clean",
          timeBasis: "recorded", publisherPublishedAt: "2026-11-29T11:59:00.000Z" }),
        expect.objectContaining({ kind: "review", stage: "summary", decision: "pass", timeBasis: "snapshot",
          reviewId: "summary-released-fixture", usageId: "different-summary-usage" }),
        expect.objectContaining({ kind: "review", stage: "image", decision: "pass", usageId: "different-image-usage" }),
        expect.objectContaining({ kind: "article-released", articleId: "released-fixture", releaseSequence: 1,
          publicSlug: null, publicHeadline: null,
          openAi: { status: "no-call", confirmedMicroUsd: 0 } }),
        expect.objectContaining({ kind: "projection-change", action: "release", articleId: "released-fixture" }),
        expect.objectContaining({ kind: "media-quota-observed", service: "r2" }),
        expect.objectContaining({ kind: "media-operation-settled", action: "put", status: "confirmed" }),
        expect.objectContaining({ kind: "operator-withdrawal", targetId: "released-fixture", eventId: withdrawal.eventId }),
        expect.objectContaining({ kind: "article-withdrawn", articleId: "released-fixture" }),
        expect.objectContaining({ kind: "model-reserved", usageId: "different-summary-usage", purpose: "summary",
          openAi: { status: "reserved", reservationBoundMicroUsd: 99, confirmedMicroUsd: null } }),
        expect.objectContaining({ kind: "model-settled", usageId: "different-summary-usage", at: settledAt,
          reviewId: "summary-released-fixture", itemId: "released-fixture",
          openAi: { status: "confirmed", confirmedMicroUsd: 37 } }),
        expect.objectContaining({ kind: "model-settled", usageId: "different-image-usage", purpose: "image",
          openAi: { status: "confirmed", confirmedMicroUsd: 23 } }),
        expect.objectContaining({ kind: "model-settled", usageId: "rejected-image-usage", purpose: "image",
          itemId: null, reviewId: null, modelReportedImageSafe: false, modelReportedImageRelevant: true,
          modelReportedImageCredited: false, openAi: { status: "confirmed", confirmedMicroUsd: 18 } }),
        expect.objectContaining({ kind: "model-status", usageId: "uncertain-usage", purpose: "translation",
          timeBasis: "snapshot", at: report.asOf,
          openAi: { status: "unknown", reservationBoundMicroUsd: 99, confirmedMicroUsd: null } }),
        expect.objectContaining({ kind: "model-status", usageId: "outstanding-usage", purpose: "fidelity",
          openAi: { status: "reserved", reservationBoundMicroUsd: 99, confirmedMicroUsd: null } }),
      ]));

      const recentArgs = ["--file", filename, "--since", "2026-11-29T13:00:02+01:00", "--limit", "3"];
      const recent = JSON.parse(activity(recentArgs).stdout);
      expect(recent.truncated).toBe(true);
      expect(recent.events).toHaveLength(3);
      expect(recent.events.every(({ timeBasis }: { timeBasis: string }) => timeBasis === "recorded")).toBe(true);
      expect(recent.snapshots).toMatchObject({ limit: 3, truncated: true });
      expect(recent.snapshots.events).toHaveLength(3);
      expect(recent.events.every(({ at }: { at: string }) => at >= settledAt)).toBe(true);
      const stable = (events: typeof recent.events) =>
        events.map(({ at, ...event }: { at: string; timeBasis: string }) => [event.timeBasis === "snapshot" ? null : at, event]);
      expect(stable(JSON.parse(activity(recentArgs).stdout).events)).toEqual(stable(recent.events));
    } finally { fixture.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("uses the trusted hosted target in a read-only transaction with mocked transport", async () => {
  const statements: Array<{ sql: string; args?: Array<{ type: string; value: string }> }> = [];
  vi.stubEnv("DOBROVINKY_WRITER_PRIMARY_URL", "https://activity-fixture.invalid");
  vi.stubEnv("DOBROVINKY_WRITER_TOKEN", "fixture-authorization");
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url);
    expect(url.hostname).toBe("activity-fixture.invalid");
    if (request.method === "GET" && url.pathname === "/v3-protobuf") return new Response(null, { status: 404 });
    expect(url.pathname).toBe("/v2/pipeline");
    expect(request.headers.get("authorization")).toBe("Bearer fixture-authorization");
    const { requests } = await request.json() as { requests: Array<{
      type: string; sql?: string; sql_id?: number; stmt?: (typeof statements)[number] & { sql_id?: number };
      batch?: { steps: Array<{ stmt: (typeof statements)[number] & { sql_id?: number } }> };
    }> };
    const sqlCache = new Map<number, string>();
    const execute = (stmt: (typeof statements)[number] & { sql_id?: number }) => {
      statements.push({ ...stmt, sql: stmt.sql ?? sqlCache.get(stmt.sql_id!)! });
      return { cols: [], rows: [], affected_row_count: 0 };
    };
    const results = requests.map(({ type, stmt, batch, sql, sql_id }) => {
      if (type === "store_sql") sqlCache.set(sql_id!, sql!);
      return { type: "ok", response: { type,
        ...(type === "execute" ? { result: execute(stmt!) } : {}),
        ...(type === "batch" ? { result: { step_results: batch!.steps.map(step => execute(step.stmt)),
          step_errors: batch!.steps.map(() => null) } } : {}) } };
    });
    return Response.json({ baton: "fixture-transaction", results });
  });
  try {
    expect(await runActivityCli(["--hosted", "--limit", "3"])).toMatchObject({
      limit: 3, truncated: false, events: [], snapshots: { limit: 3, truncated: false, events: [] },
    });
    expect(statements.map(stmt => stmt.sql.split(/\s/, 1)[0])).toEqual(["BEGIN", "WITH", "COMMIT"]);
    expect(statements[0].sql).toBe("BEGIN TRANSACTION READONLY");
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("rejects invalid filters and leaves missing SQLite files absent", () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-activity-missing-"));
  try {
    const filename = join(dir, "missing.sqlite");
    for (const args of [[], ["--hosted"], ["--file", filename], ["--file", filename, "--limit", "1001"],
      ["--file", filename, "--limit", "0"], ["--file", filename, "--limit", "1.5"],
      ["--file", filename, "--since", "2026-02-30T12:00:00Z"]]) {
      const result = activity(args);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).not.toContain(filename);
      expect(result.stderr).toMatch(args.length > 2 || args.length < 2 ? /ingestion-activity requires/ : /Verify the database/i);
    }
    expect(existsSync(filename)).toBe(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
