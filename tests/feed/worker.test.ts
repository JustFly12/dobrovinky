import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import { createPublicationWorker } from "../../worker/publication/cycle";

it("coalesces release work within a slot and dispatches refresh after the feature commit", async () => {
  const at = Date.UTC(2026, 10, 29, 12, 14);
  let now = at;
  const clock = () => now;
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-release-"));
  const target = { kind: "local" as const, filename: join(dir, "release.sqlite") };
  const migrator = createMigrator(target, clock);
  await migrator.migrate();
  migrator.close();
  const writer = createWriter(target, { clock });
  try {
    const delivered: string[] = [];
    const worker = createPublicationWorker({ writer, clock, owner: "test", policyVersion: "recorded",
      deliverRefresh: async fence => {
        const events = await writer.listDueRefresh(fence);
        for (const event of events) {
          expect(event.kind).toBe("feature");
          delivered.push(event.id);
          await writer.finishRefresh(fence, event.id, event.attempts);
        }
        return { acknowledged: events.length, deferred: 0 };
      } });
    expect(await worker.tick()).toMatchObject({ status: "finished", feature: { created: true }, refresh: { acknowledged: 1 } });
    expect(await worker.tick()).toEqual({ status: "skipped" });
    now += 60_000;
    expect(await worker.tick()).toMatchObject({ status: "finished", feature: { created: false }, refresh: { acknowledged: 0 } });
    expect(delivered).toHaveLength(1);
  } finally {
    writer.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("dispatches and retries committed outbox events through the configured release command", async () => {
  const { runPublicationCli } = await import("../../worker/publication/cli");
  const { verifyRefreshRequest } = await import("../../lib/feed/refresh");
  let now = Date.UTC(2026, 10, 29, 12);
  const clock = () => now;
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-release-cli-"));
  const target = { kind: "local" as const, filename: join(dir, "release.sqlite") };
  const migrator = createMigrator(target, clock);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const writer = createWriter(target, { clock });
  const args = ["release-tick", "--policy-version", "recorded", "--file", target.filename];
  const key = Buffer.alloc(32, 73);
  const seen: Awaited<ReturnType<typeof verifyRefreshRequest>>[] = [];
  try {
    const env = { DOBROVINKY_REFRESH_URL: "https://reader.example.org/api/internal/refresh",
      DOBROVINKY_REFRESH_SECRET: key.toString("base64url") };
    const send = async (request: Request) => {
      const message = await verifyRefreshRequest(request, key, now);
      expect(await writer.listRefresh(now)).toEqual(expect.arrayContaining([expect.objectContaining({ id: message.eventId })]));
      seen.push(message);
      if (seen.length === 1) throw new Error("response lost");
      return new Response(null, { status: 204 });
    };
    const configured = { env, clock, send };
    expect(await runPublicationCli(args, configured)).toMatchObject({ refresh: { acknowledged: 0, deferred: 1 } });
    expect(await writer.listRefresh(now + 15_000)).toMatchObject([{ attempts: 1, id: seen[0].eventId }]);
    now += 15_000;
    expect(await runPublicationCli(args, configured)).toMatchObject({ refresh: { acknowledged: 1, deferred: 0 } });
    expect(seen[1]).toEqual({ ...seen[0], timestamp: now });
    expect(await writer.listRefresh(now + 3_600_000)).toEqual([]);
    await expect(runPublicationCli(args, { ...configured, env: { DOBROVINKY_REFRESH_URL: env.DOBROVINKY_REFRESH_URL } }))
      .rejects.toThrow(/refresh configuration/i);
  } finally {
    writer.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
