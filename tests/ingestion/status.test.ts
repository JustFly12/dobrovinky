import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import type { Dispatch } from "../../lib/ingestion/fetch";
import { pilots } from "../../lib/ingestion/sources";
import { createIngestion } from "../../worker/ingestion/cycle";

function status(args: string[]) {
  const { PATH, SystemRoot } = process.env;
  return spawnSync(process.execPath, ["--import", "tsx", "worker/index.mjs", "ingestion-status", ...args], {
    env: { PATH, SystemRoot, NODE_ENV: "test" }, encoding: "utf8", timeout: 5000,
  });
}

it("reports an injected feed failure on the next read and retains unrelated sources", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-status-"));
  const filename = join(dir, "fixture.sqlite");
  const target = { kind: "local" as const, filename };
  const [science, mit, upworthy] = pilots;
  let now = Date.parse("2026-12-04T10:00:00Z");
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  let failing = false;
  const dispatch: Dispatch = async ({ url }) => {
    const robots = url.pathname === "/robots.txt";
    const isScience = url.hostname === science.publisher.domain;
    const body = robots ? "User-agent: *\nDisallow:" : failing && !isScience ? "<rss><channel>"
      : readFileSync(`tests/ingestion/fixtures/${isScience ? science.source.id : mit.source.id}.xml`, "utf8")
        .replace("Astronomie", "Fixture category outside the allowlist");
    return {
      status: 200, headers: { "content-type": robots ? "text/plain" : "application/rss+xml", etag: '"fixture-etag"' },
      body: (async function* () { yield Buffer.from(body); })(),
    };
  };
  try {
    const migrator = createMigrator(target, clock.now);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const writer = createWriter(target, { clock: clock.now });
    try {
      for (const { source, publisher } of [science, mit]) {
        await writer.putPublisher({ ...publisher, enabled: true });
        await writer.putSource({ ...source, enabled: true });
      }
      await writer.putSource(upworthy.source);
      const ingestion = createIngestion({
        writer, clock, dispatch, resolve: async () => ["93.184.216.34"], owner: "fixture-lease-owner",
      });
      expect(await ingestion.tick()).toMatchObject({ polled: 2, pollFailures: 0 });
      const before = status(["--file", filename]);
      expect(before.status, before.stderr).toBe(0);
      const [successful] = JSON.parse(before.stdout).jobs;
      expect(successful).toMatchObject({ job: "ingestion", outcome: "success", reason: null });
      expect(successful.finishedAt).toMatch(/^2026-12-04T10:00:/);

      now = Date.parse("2026-12-04T10:15:00Z");
      failing = true;
      expect(await ingestion.tick()).toMatchObject({ polled: 1, pollFailures: 1 });
      const held = await writer.claim({ job: "publication", owner: "fixture-lease-owner", dueAt: now, ttlMs: 60_000 });
      if (!held) throw new Error("Could not claim the fixture publication job");
      await writer.finishClaim(held, "hold", 0, "Review https://fixture.invalid/private?marker=private-fixture-reason", now + 60_000);
      const walBefore = readFileSync(filename + "-wal");
      const after = status(["--file", filename]);
      expect(after.status, after.stderr).toBe(0);
      expect(after.stdout).not.toMatch(/Fixture Garden Telescope|https:\/\/|private-fixture-reason|fixture-lease-owner|fixture-etag/);
      expect(JSON.parse(after.stdout)).toMatchObject({
        jobs: [
          { job: "ingestion", outcome: "failure", reason: "ingestion-work-failed",
            startedAt: "2026-12-04T10:15:00.000Z", lastSuccessAt: successful.finishedAt },
          { job: "publication", outcome: "hold", reason: "details-omitted", retryAt: new Date(now + 60_000).toISOString() },
        ],
        sources: [
          { sourceId: mit.source.id, enabled: true, failures: 1, reason: "feed-malformed" },
          { sourceId: science.source.id, enabled: true, failures: 0, reason: null },
          { sourceId: upworthy.source.id, enabled: false, lastAttemptAt: null, lastSuccessAt: null, nextDueAt: null },
        ],
        articles: { publishedToday: 0, byReason: [{ stage: "held", reason: "discovery-category", count: 1 }] },
        budget: { unit: "micro-USD", day: { limit: 320_000 }, month: { limit: 10_000_000 } },
      });
      expect(readFileSync(filename + "-wal").equals(walBefore)).toBe(true);
    } finally { writer.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("requires a local file and does not create a missing database", () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-status-missing-"));
  try {
    const filename = join(dir, "missing.sqlite");
    for (const args of [[], ["--hosted"], ["--file", filename]]) {
      const result = status(args);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).not.toContain(filename);
      expect(result.stderr).toMatch(/ingestion-status requires --file FILE|Verify the database/i);
    }
    expect(existsSync(filename)).toBe(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
